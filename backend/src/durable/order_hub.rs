use crate::db::{is_websocket_upgrade, url_query_param as query_param};
use crate::models::OrderEvent;
use worker::*;

fn channel_tag(channel: &str, order_id: Option<&str>) -> std::result::Result<String, &'static str> {
    match channel {
        "kitchen" => Ok("kitchen".to_string()),
        "order" => {
            let order_id = order_id.unwrap_or("").trim();
            if order_id.is_empty() {
                Err("Missing order_id for order channel")
            } else {
                Ok(format!("order:{order_id}"))
            }
        }
        _ => Err("Invalid channel: expected 'kitchen' or 'order'"),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum BroadcastScope {
    All,
    KitchenAndOrder { order_id: Option<String> },
}

fn broadcast_scope(event_type: &str, order_id: Option<&str>) -> BroadcastScope {
    if event_type == "panic_mode_updated" {
        BroadcastScope::All
    } else {
        BroadcastScope::KitchenAndOrder {
            order_id: order_id.map(str::to_string),
        }
    }
}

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
        let order_id = query_param(url, "order_id");
        let tag = match channel_tag(&channel, order_id.as_deref()) {
            Ok(tag) => tag,
            Err(message) => return Response::error(message, 400),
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

        let scope = broadcast_scope(
            &event.event_type,
            event.order.as_ref().map(|order| order.id.as_str()),
        );
        match scope {
            BroadcastScope::All => {
                for ws in self.state.get_websockets() {
                    let _ = ws.send_with_str(&text);
                }
            }
            BroadcastScope::KitchenAndOrder { order_id } => {
                for ws in self.state.get_websockets_with_tag("kitchen") {
                    let _ = ws.send_with_str(&text);
                }
                if let Some(order_id) = order_id {
                    let tag = format!("order:{order_id}");
                    for ws in self.state.get_websockets_with_tag(&tag) {
                        let _ = ws.send_with_str(&text);
                    }
                }
            }
        }

        Response::from_json(&serde_json::json!({ "ok": true }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channel_tags_validate_kitchen_and_order_channels() {
        assert_eq!(channel_tag("kitchen", None).unwrap(), "kitchen");
        assert_eq!(channel_tag("kitchen", Some("ignored")).unwrap(), "kitchen");
        assert_eq!(
            channel_tag("order", Some(" ord-123 ")).unwrap(),
            "order:ord-123"
        );
        assert_eq!(
            channel_tag("order", None).unwrap_err(),
            "Missing order_id for order channel"
        );
        assert_eq!(
            channel_tag("order", Some("   ")).unwrap_err(),
            "Missing order_id for order channel"
        );
        assert_eq!(
            channel_tag("unknown", Some("ord-1")).unwrap_err(),
            "Invalid channel: expected 'kitchen' or 'order'"
        );
    }

    #[test]
    fn broadcast_scope_routes_panic_events_to_all_websockets() {
        assert_eq!(
            broadcast_scope("panic_mode_updated", None),
            BroadcastScope::All
        );
        assert_eq!(
            broadcast_scope("panic_mode_updated", Some("ord-1")),
            BroadcastScope::All
        );
        assert_eq!(
            broadcast_scope("order_updated", Some("ord-1")),
            BroadcastScope::KitchenAndOrder {
                order_id: Some("ord-1".to_string())
            }
        );
        assert_eq!(
            broadcast_scope("order_created", Some("ord-2")),
            BroadcastScope::KitchenAndOrder {
                order_id: Some("ord-2".to_string())
            }
        );
        assert_eq!(
            broadcast_scope("order_updated", None),
            BroadcastScope::KitchenAndOrder { order_id: None }
        );
    }

    #[test]
    fn panic_mode_event_round_trips_and_keeps_serialized_type() {
        let event = OrderEvent {
            event_type: "panic_mode_updated".to_string(),
            restaurant_id: "rest-1".to_string(),
            order: None,
            panic_mode: Some(true),
            timestamp: "2026-12-18T12:00:00.000Z".to_string(),
        };
        let raw = serde_json::to_string(&event).unwrap();
        let value: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(value["type"].as_str(), Some("panic_mode_updated"));
        assert_eq!(value["panic_mode"].as_bool(), Some(true));

        let parsed: OrderEvent = serde_json::from_str(&raw).unwrap();
        assert_eq!(parsed.event_type, "panic_mode_updated");
        assert_eq!(parsed.panic_mode, Some(true));
        assert_eq!(
            broadcast_scope(
                &parsed.event_type,
                parsed.order.as_ref().map(|order| order.id.as_str())
            ),
            BroadcastScope::All
        );
    }
}
