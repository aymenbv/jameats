use crate::models::OrderEvent;
use worker::*;

#[durable_object]
pub struct OrderHub {
    state: State,
}

impl DurableObject for OrderHub {
    fn new(state: State, _env: Env) -> Self {
        Self { state }
    }

    async fn fetch(&self, mut req: Request) -> Result<Response> {
        let url = req.url()?;
        let path = url.path().to_string();

        if req.method() == Method::Get && path.ends_with("/ws") {
            return self.handle_websocket(&req, &url);
        }

        if req.method() == Method::Post && path.ends_with("/broadcast") {
            return self.handle_broadcast(&mut req).await;
        }

        Response::error("Not found", 404)
    }

    async fn websocket_message(
        &self,
        ws: WebSocket,
        message: WebSocketIncomingMessage,
    ) -> Result<()> {
        if let WebSocketIncomingMessage::String(text) = message {
            if text.trim() == "ping" {
                ws.send_with_str("pong")?;
            }
        }
        Ok(())
    }

    async fn websocket_close(
        &self,
        _ws: WebSocket,
        _code: usize,
        _reason: String,
        _was_clean: bool,
    ) -> Result<()> {
        Ok(())
    }
}

impl OrderHub {
    fn handle_websocket(&self, req: &Request, url: &Url) -> Result<Response> {
        if !is_websocket_upgrade(req) {
            return Response::error("Expected Upgrade: websocket header", 400);
        }

        let channel = query_param(url, "channel").unwrap_or_default();
        let tag = match channel.as_str() {
            "kitchen" => "kitchen".to_string(),
            "order" => {
                let order_id = query_param(url, "order_id").unwrap_or_default();
                let order_id = order_id.trim();
                if order_id.is_empty() {
                    return Response::error("Missing order_id for order channel", 400);
                }
                format!("order:{order_id}")
            }
            _ => return Response::error("Invalid channel: expected 'kitchen' or 'order'", 400),
        };

        let pair = WebSocketPair::new()?;
        self.state
            .accept_websocket_with_tags(&pair.server, &[tag.as_str()]);
        Response::from_websocket(pair.client)
    }

    async fn handle_broadcast(&self, req: &mut Request) -> Result<Response> {
        let body = req.text().await?;
        let event: OrderEvent = match serde_json::from_str(&body) {
            Ok(event) => event,
            Err(err) => return Response::error(format!("Invalid OrderEvent JSON: {err}"), 400),
        };
        let text = serde_json::to_string(&event)?;

        if event.event_type == "panic_mode_updated" {
            for ws in self.state.get_websockets() {
                let _ = ws.send_with_str(&text);
            }
        } else {
            for ws in self.state.get_websockets_with_tag("kitchen") {
                let _ = ws.send_with_str(&text);
            }
            if let Some(order) = event.order.as_ref() {
                let tag = format!("order:{}", order.id);
                for ws in self.state.get_websockets_with_tag(&tag) {
                    let _ = ws.send_with_str(&text);
                }
            }
        }

        Response::from_json(&serde_json::json!({ "ok": true }))
    }
}

fn is_websocket_upgrade(req: &Request) -> bool {
    req.headers()
        .get("Upgrade")
        .ok()
        .flatten()
        .map(|value| value.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
}

fn query_param(url: &Url, key: &str) -> Option<String> {
    for (k, v) in url.query_pairs() {
        if k.as_ref() == key {
            return Some(v.into_owned());
        }
    }
    None
}
