# JamEats App

الواجهة الأمامية لمنصة **JamEats** المبنية بـ **Next.js (App Router + Static Export)** وTailwind CSS، وتعمل فوق واجهة برمجة تطبيقات **Rust (Cloudflare Workers + D1 + Durable Objects)**.

## التطوير المحلي

1. شغّل الواجهة الخلفية وملفات الموقع المصدّرة معاً:
   ```bash
   cd ../backend
   npx wrangler dev --port 8787 --ip 127.0.0.1
   ```
2. أو شغّل واجهة التطوير الأمامية مع الحفاظ على عمل الواجهة الخلفية على `127.0.0.1:8787`:
   ```bash
   npm run dev
   ```

## البناء والتحقق

```bash
npx tsc --noEmit
npm run lint
npm run build
```

يُصدَّر الناتج الثابت إلى `app/out/` ويُقدَّم مباشرةً عبر إعدادات `[assets]` في [backend/wrangler.toml](../backend/wrangler.toml).
