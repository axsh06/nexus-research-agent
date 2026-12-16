export type Source = { url: string; title: string; body: string; kind: string };
export type Claim = { source: number; quote: string };
export type State = {
  topic: string;
  mode: string;
  lang: string;
  queries: string[];
  steps?: string[];
  summary?: string;
  claims?: Claim[];
  sources?: Source[];
  calls?: { tool: string; query: string; found: number; ok: boolean }[];
  elapsed?: number;
  tokens?: number;
  warnings?: string[];
};
export type Run = {
  id: string;
  created: string;
  status: string;
  favorite: boolean;
  state: State;
};
export const base = "/api/v1/research";
export const local = () =>
  location.hostname.endsWith(".github.io") ||
  location.search.includes("demo=1");
export async function api(url: string, data?: unknown, method?: string) {
  const r = await fetch(url, {
    method: method || (data ? "POST" : "GET"),
    headers: { "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!r.ok) throw Error(r.status + " " + (await r.text()).slice(0, 140));
  return r.json();
}
const clean = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
async function lookup(
  tool: string,
  q: string,
  signal: AbortSignal,
): Promise<Source[]> {
  const cross = tool === "crossref";
  const params = new URLSearchParams(
    cross
      ? ({
          "query.bibliographic": q,
          rows: "8",
          select: "title,DOI,abstract,published",
        } as Record<string, string>)
      : {
          action: "query",
          generator: "search",
          gsrsearch: q,
          gsrlimit: "5",
          prop: "extracts",
          exintro: "1",
          explaintext: "1",
          exlimit: "5",
          format: "json",
          origin: "*",
        },
  );
  const wiki = "https://" + tool + ".wikipedia.org";
  const url =
    (cross ? "https://api.crossref.org/works?" : wiki + "/w/api.php?") + params;
  const r = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
  });
  if (!r.ok) throw Error(String(r.status));
  const result = await r.json();
  if (cross)
    return result.message.items
      .filter((x: any) => x.abstract && x.title?.length && x.DOI)
      .map((x: any) => ({
        url: "https://doi.org/" + encodeURI(x.DOI),
        title: clean(x.title[0]),
        kind: tool,
        body: clean(x.abstract).slice(0, 2000),
      }));
  return Object.values(result.query?.pages ?? {})
    .sort((a: any, b: any) => a.index - b.index)
    .map((x: any) => ({
      url: wiki + "/?curid=" + x.pageid,
      title: x.title,
      kind: tool,
      body: clean(x.extract || "").slice(0, 2000),
    }));
}
export function extract(s: State) {
  const terms = s.topic
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((x) => x.length > 3);
  const score = (x: string) =>
    terms.filter((t) => x.toLowerCase().includes(t)).length;
  return (s.sources || []).flatMap((src, i) => {
    const candidates = src.body
      .split(/(?<=[.!?])\s+(?=[\p{Lu}\d])/u)
      .filter((x) => x.length >= 30 && x.length <= 600 && /[.!?]$/.test(x));
    const quote = candidates.sort((a, b) => score(b) - score(a))[0];
    return quote ? [{ source: i + 1, quote }] : [];
  });
}
export async function research(
  item: Run,
  signal: AbortSignal,
  emit: (r: Run) => void,
) {
  const r = structuredClone(item),
    s = r.state,
    start = Date.now(),
    previous = s.elapsed || 0;
  const [max, cap, timeout] = (
    {
      quick: [3, 5, 120],
      standard: [8, 15, 420],
      deep: [15, 30, 900],
    } as Record<string, number[]>
  )[s.mode];
  const checkpoint = (step: string) => {
    s.elapsed = previous + Date.now() - start;
    s.steps = [...(s.steps || []), step];
    emit(structuredClone(r));
  };
  const q = s.queries[0] || s.topic,
    last = s.queries.at(-1) || q;
  const jobs = [
    [s.lang, q],
    ["en", last],
    ["crossref", last],
    ...s.queries.flatMap((x) => [
      ["en", x],
      ["crossref", x],
      [s.lang, x],
    ]),
    ...[
      "overview",
      "applications",
      "limitations",
      "review",
      "methods",
      "analysis",
    ].flatMap((x) => [
      ["crossref", last + " " + x],
      ["en", last + " " + x],
    ]),
  ]
    .filter(
      (a, i, all) => all.findIndex((b) => a[0] === b[0] && a[1] === b[1]) === i,
    )
    .slice(0, max);
  s.calls ??= [];
  s.sources ??= [];
  checkpoint("plan");
  while (s.calls.length < jobs.length && s.sources.length < cap) {
    const batch = jobs.slice(s.calls.length, s.calls.length + 3);
    const out = await Promise.allSettled(
      batch.map(([tool, query]) => lookup(tool, query, signal)),
    );
    if (signal.aborted) {
      r.status = "paused";
      checkpoint("paused");
      return;
    }
    out.forEach((x, i) =>
      s.calls!.push({
        tool: batch[i][0],
        query: batch[i][1],
        found: x.status === "fulfilled" ? x.value.length : 0,
        ok: x.status === "fulfilled",
      }),
    );
    for (let i = 0; i < 8; i++)
      for (const res of out) {
        const v = res.status === "fulfilled" && res.value[i];
        if (
          v &&
          v.body.length >= 60 &&
          s.sources.length < cap &&
          !s.sources.some((a) => a.url === v.url)
        )
          s.sources.push(v);
      }
    checkpoint("search");
    s.claims = extract(s);
    checkpoint("check");
    if (Date.now() - start >= timeout * 1000) break;
  }
  if (s.calls.some((c) => !c.ok)) s.warnings = ["Some source requests failed"];
  r.status = s.claims?.length ? "done" : "empty";
  checkpoint("review");
}
export function markdown(s: State) {
  return (
    "# " +
    s.topic +
    "\n\n" +
    (s.summary ? "## AI draft · verify against sources\n\n" + s.summary : "") +
    "\n\n" +
    s.claims
      ?.map((x) => {
        const src = s.sources![x.source - 1];
        return (
          "> " +
          x.quote +
          "\n\n[" +
          x.source +
          "] " +
          src.title +
          " — " +
          src.url
        );
      })
      .join("\n\n")
  );
}
