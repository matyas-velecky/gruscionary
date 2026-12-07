# Gruscionary

Gruscionary je český slovníček a sbírka citátů. Frontend lze hostovat jako statické stránky na GitHub Pages; Supabase ukládá záznamy, aby byly sdílené mezi všemi návštěvníky.

## Lokální spuštění

```sh
python3 -m http.server 8080
```

Nejdřív nastavte Supabase podle následující části a poté otevřete <http://localhost:8080>.

## Nastavení sdílené databáze

1. Vytvořte projekt v [Supabase](https://supabase.com/).
2. V SQL Editoru spusťte:

   ```sql
   create table public.words (
     id uuid primary key default gen_random_uuid(),
     word text not null,
     pronunciation text not null,
     image text not null,
     created_at timestamptz not null default now()
   );

   create table public.quotes (
     id uuid primary key default gen_random_uuid(),
     text text not null,
     author text not null default '',
     created_at timestamptz not null default now()
   );

   alter table public.words enable row level security;
   alter table public.quotes enable row level security;

   grant select, insert on public.words to anon;
   grant select, insert on public.quotes to anon;

   create policy "Anyone can read words"
     on public.words for select to anon using (true);
   create policy "Anyone can add words"
     on public.words for insert to anon with check (true);
   create policy "Anyone can read quotes"
     on public.quotes for select to anon using (true);
   create policy "Anyone can add quotes"
     on public.quotes for insert to anon with check (true);
   ```

3. V dashboardu Supabase otevřete projekt a přejděte na **Project Settings → API Keys**. Zkopírujte **Publishable key** (začíná `sb_publishable_`) do `supabasePublishableKey` v `config.js`. Project URL vložte do `supabaseUrl`. Publishable key je určený pro frontend; nikdy nepoužívejte Secret key (`sb_secret_...`).
4. Publikujte `index.html`, `style.css`, `main.js`, `config.js` a `god.jpg` přes GitHub Pages.

Zápis je veřejný a anonymní, stejně jako čtení. Protože kdokoli může přidávat záznamy, veřejný web může být zneužit pro spam. Přidejte ochranu proti zneužití, pokud ji váš projekt vyžaduje. Dříve uložené záznamy v `localStorage` zůstávají na původním zařízení a nejsou automaticky odesílány do sdílené databáze.

## Docker

```sh
docker build -t gruscionary .
docker run --detach --name gruscionary --publish 8080:80 gruscionary
```
