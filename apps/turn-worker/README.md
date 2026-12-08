# TexIt TURN credentials (Cloudflare Worker)

TexIt's real-time collaboration is peer-to-peer (WebRTC). On some networks — **mobile data (carrier-grade NAT)**,
corporate or university firewalls — two browsers can't open a direct connection and joining fails with
*"could not connect to peer … after exchanging SDP"*. A **TURN relay** fixes that: it forwards the traffic, which stays
end-to-end encrypted (the relay only sees ciphertext).

This Worker issues **short-lived Cloudflare TURN credentials** so the TURN key never ships in the web app.
`GET /ice` → `{ "iceServers": [...], "ttl": 86400 }`, only for the origins in `ALLOWED_ORIGINS`.

## Deploy (≈ 5 minutes)

1. **Create a TURN key** — Cloudflare dashboard → *Realtime* → *TURN Server* → *Create*. Copy the **Key ID** and the
   **API token / secret** (the secret is shown only once).
2. **Deploy the Worker** (needs a free Cloudflare account):

   ```bash
   cd apps/turn-worker
   npx wrangler login
   npx wrangler secret put TURN_KEY_ID          # paste the Key ID
   npx wrangler secret put TURN_KEY_API_TOKEN   # paste the secret
   npx wrangler deploy                          # → https://texit-turn.<your-subdomain>.workers.dev
   ```

3. **Check it**: `curl -H "Origin: https://fernandevdaza.github.io" https://texit-turn.<your-subdomain>.workers.dev/ice`
4. **Use it**
   - *Published app & installers*: GitHub repo → *Settings → Secrets and variables → Actions → Variables* →
     `TEXIT_ICE_ENDPOINT = https://texit-turn.<your-subdomain>.workers.dev/ice`, then re-run the Pages / Desktop workflows.
   - *Just you*: TexIt → *Settings → Collaboration → TURN credentials URL* → paste the URL → **Test relay**.

Edit `ALLOWED_ORIGINS` in `wrangler.toml` if you host TexIt elsewhere (`texit://app` is the desktop app).

## Cost and limits

Cloudflare bills TURN egress at about **$0.05/GB** and documents a **1,000 GB free tier** (STUN is free). Only
connections that can't go direct use the relay, and LaTeX projects are small, so typical use stays far below the free
tier. Set a spending notification in Cloudflare if you publish the endpoint widely: `ALLOWED_ORIGINS` stops other
websites, but not scripts that fake the `Origin` header.

---

## Español

La colaboración de TexIt es P2P (WebRTC). Con **datos móviles** o firewalls estrictos, dos navegadores no pueden
conectarse directamente y aparece *"could not connect to peer … after exchanging SDP"*. Un **relé TURN** lo soluciona
reenviando el tráfico, que sigue cifrado de extremo a extremo.

1. Cloudflare → *Realtime* → *TURN Server* → crea una clave y copia el **Key ID** y el **secreto**.
2. `cd apps/turn-worker && npx wrangler login && npx wrangler secret put TURN_KEY_ID && npx wrangler secret put TURN_KEY_API_TOKEN && npx wrangler deploy`
3. En GitHub → *Settings → Secrets and variables → Actions → Variables* crea `TEXIT_ICE_ENDPOINT` con
   `https://texit-turn.<tu-subdominio>.workers.dev/ice` y vuelve a ejecutar los workflows de Pages y Desktop
   (o pégala en TexIt → *Configuración → Colaboración → URL de credenciales TURN* → **Probar relé**).

Coste: ~0,05 USD/GB de salida, con 1 000 GB gratis al mes según Cloudflare; solo usan el relé las conexiones que no
pueden ir directas.
