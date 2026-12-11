import "dotenv/config";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

const FROM = 1767225600; // 2026-01-01 UTC
const TO = 1793491200;   // 2026-11-01 UTC

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

async function getToken() {
  const res = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${process.env.TWITCH_CLIENT_ID}` +
      `&client_secret=${process.env.TWITCH_CLIENT_SECRET}&grant_type=client_credentials`,
    { method: "POST" }
  );
  const json = await res.json();
  return json.access_token as string;
}

async function main() {
  const token = await getToken();
  let offset = 0;
  let total = 0;

  while (true) {
    const body = `
      fields name, slug, first_release_date, cover.image_id,
        platforms.name, involved_companies.developer,
        involved_companies.publisher, involved_companies.company.name;
      where first_release_date >= ${FROM} & first_release_date < ${TO}
        & game_type = (0,8,9) & cover != null;
      sort id asc;
      limit 500;
      offset ${offset};
    `;
    const res = await fetch("https://api.igdb.com/v4/games", {
      method: "POST",
      headers: {
        "Client-ID": process.env.TWITCH_CLIENT_ID!,
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/plain",
      },
      body,
    });
    if (!res.ok) throw new Error(`IGDB error ${res.status}: ${await res.text()}`);
    const games: any[] = await res.json();
    if (games.length === 0) break;

    const rows = games.map((g) => ({
      igdb_id: g.id,
      name: g.name,
      slug: g.slug,
      release_date: new Date(g.first_release_date * 1000).toISOString().slice(0, 10),
      cover_url: g.cover
        ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover.image_id}.jpg`
        : null,
      developer: g.involved_companies?.find((c: any) => c.developer)?.company?.name ?? null,
      publisher: g.involved_companies?.find((c: any) => c.publisher)?.company?.name ?? null,
      platforms: g.platforms?.map((p: any) => p.name) ?? [],
    }));

    const { error } = await supabase.from("games").upsert(rows, { onConflict: "igdb_id" });
    if (error) throw new Error(JSON.stringify(error, null, 2));

    total += rows.length;
    offset += 500;
    console.log(`Imported ${total} games...`);
    await new Promise((r) => setTimeout(r, 300)); // stay under IGDB's rate limit
  }
  console.log(`Done. ${total} games total.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});