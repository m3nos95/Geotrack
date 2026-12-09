# labtrak-ai

Reads a photographed Field Control or concrete handwritten sheet, or a plant concrete ticket.

## Sheet mode (existing)

The browser sends the image and the sheet prompt. This function calls Anthropic with the `ANTHROPIC_API_KEY` secret. It does not store that key in the page.

Optional gate: set `LABTRAK_AI_PRODUCT_KEY` (or `AI_PRODUCT_KEY`). The page sends the same value in `x-labtrak-ai-key`. Techs enter that product key in LabTrak Settings. It is saved in this browser as `ai_key`.

## Ticket mode (`purpose: "concrete_ticket"`)

Used by the concrete e-ticket upload (photo, JPEG/PNG/WebP, or a PDF). The function:

- Ignores any client-supplied `prompt` and uses a server-owned JSON shape.
- Checks the caller's login against `st_user_profiles` (`supplier`, `admin`, `section_admin`, `field`, `lab`, `concrete`).
- Does **not** require `x-labtrak-ai-key` (plants do not have that key). Sheet mode keeps its key gate.
- Accepts `image` (`png|jpeg|webp`) or `document` (`application/pdf`). Caps decoded size at 8 MB.
- Caps `max_tokens` at 2000.
- Applies a simple in-memory rate limit of 30 reads per user per hour (resets if the function isolate restarts).

Secrets: `ANTHROPIC_API_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

JWT verification stays on (do not add this function to `supabase/config.toml`).

Deploy:

```
supabase functions deploy labtrak-ai
supabase secrets set ANTHROPIC_API_KEY=...
```
