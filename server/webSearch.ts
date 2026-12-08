export interface WebSearchSource {
  title: string;
  url: string;
}

export interface ServerWebSearchResult {
  query: string;
  snippets: string[];
  webSources: WebSearchSource[];
}

const SEARCH_TIMEOUT_MS = 3_200;

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function instructionNeedsWebSearch(instruction: string): boolean {
  const text = instruction.trim().toLowerCase();
  if (!text) {
    return false;
  }

  if (/https?:\/\/[^\s]+/i.test(text)) {
    return true;
  }

  const explicitlyLocalOnly =
    /\b(en el c[oó]digo|en este archivo|en los archivos|en el proyecto|en index\.html|en styles?\.css)\b/i.test(
      text,
    ) &&
    !/\b(en la web|en internet|google|online|documentaci[oó]n oficial|novedad|última versi[oó]n)\b/i.test(
      text,
    );
  if (explicitlyLocalOnly) {
    return false;
  }

  const webTriggerPatterns: RegExp[] = [
    /\b(busca|buscar|b[uú]squeda|googlea|investiga|averigua)\b/i,
    /\b(en la web|en internet|por internet|web|online|en l[ií]nea)\b/i,
    /\b(documentaci[oó]n oficial|docs|mdn|wikipedia|npm|github)\b/i,
    /\b(versi[oó]n estable|última versi[oó]n|ultima version|versi[oó]n actual|version actual|novedades|lanzamiento|noticias|tendencias|actualidad)\b/i,
    /\b(qu[eé] es|que es|qui[eé]n es|quien es|cu[aá]ndo sali[oó]|cuando salio|comparativa|ejemplos reales)\b/i,
    /\b(2025|2026|hoy|reciente|actualizado)\b/i,
  ];

  return webTriggerPatterns.some((pattern) => pattern.test(text));
}

function foldAccents(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function extractSearchQuery(instruction: string): string {
  const cleaned = instruction
    .replace(/https?:\/\/[^\s]+/gi, ' ')
    .replace(
      /\b(por favor|busca en la web|buscar en la web|busca en internet|buscar en internet|busca|buscar|investiga|averigua|dime|explica|explicame|explícame|menciona brevemente|para qu[eé] sirve|no modifiques el c[oó]digo|sin modificar el c[oó]digo|todav[ií]a|cu[aá]l es|cual es|qu[eé] es|que es|la versi[oó]n estable m[aá]s reciente de|la [uú]ltima versi[oó]n de|versi[oó]n m[aá]s reciente de|informaci[oó]n sobre|acerca de)\b/gi,
      ' ',
    )
    .replace(/[¿?¡!"'`()[\]{},.;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const stopWords = new Set([
    'el',
    'la',
    'los',
    'las',
    'un',
    'una',
    'unos',
    'unas',
    'de',
    'del',
    'en',
    'y',
    'o',
    'a',
    'para',
    'por',
    'con',
    'sobre',
    'que',
    'como',
    'cual',
    'cuales',
    'quien',
    'donde',
    'cuando',
    'mas',
    'actual',
    'reciente',
    'estable',
    'ultima',
    'ultimo',
    'novedad',
    'novedades',
    'sirve',
    'funciona',
    'web',
    'internet',
    'codigo',
    'diseno',
    'proyecto',
    'dame',
    'quiero',
    'necesito',
    'puedes',
    'clave',
    'brevemente',
    'usar',
    'aplicar',
    'hoy',
    'what',
    'the',
    'for',
    'and',
    'latest',
    'version',
    'stable',
  ]);

  const tokens = cleaned
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !stopWords.has(foldAccents(t)));

  const finalQuery = (tokens.length > 0 ? tokens : cleaned.split(' '))
    .filter(Boolean)
    .slice(0, 6)
    .join(' ')
    .slice(0, 90)
    .trim();

  return finalQuery || instruction.trim().slice(0, 80);
}

function getQueryKeywords(query: string): string[] {
  return foldAccents(query)
    .split(/[^a-z0-9.+-]+/)
    .filter((t) => t.length >= 2);
}

function matchesAnyKeyword(text: string, keywords: string[]): boolean {
  if (keywords.length === 0) {
    return true;
  }
  const folded = foldAccents(text);
  return keywords.some((kw) => folded.includes(kw));
}

function stripTagsAndEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchDuckDuckGo(query: string): Promise<{
  snippets: string[];
  sources: WebSearchSource[];
}> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'DesktopPreviewStudio/1.0' },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!resp.ok) {
    return { snippets: [], sources: [] };
  }
  const data = (await resp.json()) as {
    Heading?: string;
    AbstractText?: string;
    AbstractURL?: string;
    RelatedTopics?: Array<{
      Text?: string;
      FirstURL?: string;
    }>;
  };

  const snippets: string[] = [];
  const sources: WebSearchSource[] = [];

  if (data.AbstractText && data.AbstractText.trim()) {
    snippets.push(
      `[DuckDuckGo${data.Heading ? ` · ${data.Heading}` : ''}] ${data.AbstractText.trim().slice(0, 420)}`,
    );
    if (data.AbstractURL && isSafeHttpUrl(data.AbstractURL)) {
      sources.push({
        title: (data.Heading || 'DuckDuckGo').slice(0, 100),
        url: data.AbstractURL,
      });
    }
  }

  const related = Array.isArray(data.RelatedTopics) ? data.RelatedTopics : [];
  for (const item of related.slice(0, 2)) {
    if (item?.Text && item.Text.trim()) {
      snippets.push(`[DuckDuckGo relacionado] ${item.Text.trim().slice(0, 220)}`);
    }
    if (item?.FirstURL && isSafeHttpUrl(item.FirstURL)) {
      sources.push({
        title: (item.Text || 'Referencia').slice(0, 70),
        url: item.FirstURL,
      });
    }
  }

  return { snippets, sources };
}

async function fetchWikipedia(
  lang: 'es' | 'en',
  query: string,
  keywords: string[],
): Promise<{ snippets: string[]; sources: WebSearchSource[] }> {
  const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=3`;
  const resp = await fetch(searchUrl, {
    headers: { 'User-Agent': 'DesktopPreviewStudio/1.0' },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!resp.ok) {
    return { snippets: [], sources: [] };
  }
  const data = (await resp.json()) as {
    query?: {
      search?: Array<{ title?: string; snippet?: string }>;
    };
  };
  const items = Array.isArray(data?.query?.search) ? data.query.search : [];
  const snippets: string[] = [];
  const sources: WebSearchSource[] = [];

  for (const item of items) {
    if (snippets.length >= 2) {
      break;
    }
    const title = (item.title ?? '').trim();
    const snippet = stripTagsAndEntities(item.snippet ?? '');
    if (!title || !matchesAnyKeyword(`${title} ${snippet}`, keywords)) {
      continue;
    }
    const pageUrl = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(
      title.replace(/ /g, '_'),
    )}`;
    if (snippet) {
      snippets.push(
        `[Wikipedia (${lang.toUpperCase()}) · ${title}] ${snippet.slice(0, 280)}`,
      );
    }
    sources.push({
      title: `${title} (Wikipedia ${lang.toUpperCase()})`,
      url: pageUrl,
    });
  }

  return { snippets, sources };
}

async function fetchMdnDocs(
  query: string,
  keywords: string[],
): Promise<{
  snippets: string[];
  sources: WebSearchSource[];
}> {
  const fetchLocale = async (locale: 'es' | 'en') => {
    const url = `https://developer.mozilla.org/api/v1/search?q=${encodeURIComponent(query)}&locale=${locale}`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'DesktopPreviewStudio/1.0' },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (!resp.ok) {
      return [];
    }
    const data = (await resp.json()) as {
      documents?: Array<{
        title?: string;
        summary?: string;
        mdn_url?: string;
      }>;
    };
    return Array.isArray(data.documents) ? data.documents.slice(0, 4) : [];
  };

  let docs = await fetchLocale('es');
  if (docs.length === 0) {
    docs = await fetchLocale('en');
  }

  const snippets: string[] = [];
  const sources: WebSearchSource[] = [];
  for (const doc of docs) {
    if (snippets.length >= 2) {
      break;
    }
    const title = (doc.title ?? '').trim();
    const summary = (doc.summary ?? '').trim();
    const mdnPath = (doc.mdn_url ?? '').trim();
    if (
      !title ||
      !mdnPath.startsWith('/') ||
      !matchesAnyKeyword(`${title} ${summary}`, keywords)
    ) {
      continue;
    }
    const fullUrl = `https://developer.mozilla.org${mdnPath}`;
    snippets.push(`[MDN · ${title}] ${summary.slice(0, 260)}`);
    sources.push({ title: `${title} (MDN)`, url: fullUrl });
  }
  return { snippets, sources };
}

async function fetchNpmPackages(
  query: string,
  keywords: string[],
): Promise<{
  snippets: string[];
  sources: WebSearchSource[];
}> {
  const snippets: string[] = [];
  const sources: WebSearchSource[] = [];

  const exactCandidate = keywords.length === 1 ? keywords[0] : '';
  if (exactCandidate && /^[a-z0-9][a-z0-9._-]{0,50}$/.test(exactCandidate)) {
    try {
      const exactResp = await fetch(
        `https://registry.npmjs.org/${encodeURIComponent(exactCandidate)}`,
        {
          headers: {
            'User-Agent': 'DesktopPreviewStudio/1.0',
            Accept: 'application/vnd.npm.install-v1+json',
          },
          signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
        },
      );
      if (exactResp.ok) {
        const pkgData = (await exactResp.json()) as {
          name?: string;
          'dist-tags'?: { latest?: string };
          modified?: string;
        };
        const latestVer = pkgData['dist-tags']?.latest;
        if (pkgData.name && latestVer) {
          const updated = pkgData.modified ? pkgData.modified.slice(0, 10) : '';
          snippets.push(
            `[npm oficial · ${pkgData.name}] Última versión estable publicada: ${latestVer}${updated ? ` (actualizada ${updated})` : ''}.`,
          );
          sources.push({
            title: `${pkgData.name} v${latestVer} (npm)`,
            url: `https://www.npmjs.com/package/${encodeURIComponent(pkgData.name)}`,
          });
        }
      }
    } catch {
      // Continuar con búsqueda general en npm
    }
  }

  const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=4`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'DesktopPreviewStudio/1.0' },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!resp.ok) {
    return { snippets, sources };
  }
  const data = (await resp.json()) as {
    objects?: Array<{
      package?: {
        name?: string;
        version?: string;
        description?: string;
        date?: string;
        links?: { homepage?: string; npm?: string };
      };
    }>;
  };
  const objects = Array.isArray(data.objects) ? data.objects : [];

  for (const entry of objects) {
    if (snippets.length >= 3) {
      break;
    }
    const pkg = entry.package;
    if (!pkg?.name || !pkg.version) {
      continue;
    }
    if (!matchesAnyKeyword(`${pkg.name} ${pkg.description ?? ''}`, keywords)) {
      continue;
    }
    const updated = pkg.date ? pkg.date.slice(0, 10) : '';
    const desc = (pkg.description ?? '').trim().slice(0, 200);
    snippets.push(
      `[npm · ${pkg.name}@${pkg.version}${updated ? ` (${updated})` : ''}] ${desc}`,
    );
    const candidateUrl = pkg.links?.homepage || pkg.links?.npm || '';
    if (candidateUrl && isSafeHttpUrl(candidateUrl)) {
      sources.push({
        title: `${pkg.name} v${pkg.version} (npm)`,
        url: candidateUrl,
      });
    }
  }
  return { snippets, sources };
}

async function fetchGoogleNewsRss(
  query: string,
  keywords: string[],
): Promise<{
  snippets: string[];
  sources: WebSearchSource[];
}> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=es&gl=ES&ceid=ES:es`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'DesktopPreviewStudio/1.0' },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!resp.ok) {
    return { snippets: [], sources: [] };
  }
  const xml = (await resp.text()).slice(0, 80_000);
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);
  const snippets: string[] = [];
  const sources: WebSearchSource[] = [];

  for (const match of itemMatches) {
    if (snippets.length >= 3) {
      break;
    }
    const block = match[1];
    const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(block);
    const linkMatch = /<link>([\s\S]*?)<\/link>/i.exec(block);
    const dateMatch = /<pubDate>([\s\S]*?)<\/pubDate>/i.exec(block);
    const title = stripTagsAndEntities(titleMatch?.[1] ?? '');
    const link = stripTagsAndEntities(linkMatch?.[1] ?? '');
    const pubDate = stripTagsAndEntities(dateMatch?.[1] ?? '');
    if (!title || !isSafeHttpUrl(link) || !matchesAnyKeyword(title, keywords)) {
      continue;
    }
    snippets.push(
      `[Noticias${pubDate ? ` · ${pubDate.slice(0, 16)}` : ''}] ${title}`,
    );
    sources.push({
      title: title.slice(0, 100),
      url: link,
    });
  }

  return { snippets, sources };
}

export async function performServerWebSearch(
  instruction: string,
): Promise<ServerWebSearchResult> {
  const query = extractSearchQuery(instruction);
  const keywords = getQueryKeywords(query);
  const lower = instruction.toLowerCase();

  const looksTechnicalWeb =
    /\b(html|css|js|javascript|typescript|dom|grid|flex|container|animaci[oó]n|vite|tailwind|bootstrap|react|vue|svelte|astro|gsap|three|chart|lucide|fuente|icono|librer[ií]a|framework|package|paquete|versi[oó]n|version|npm|api|browser|navegador|wcag)\b/i.test(
      lower,
    );
  const looksNewsOrLatest =
    /\b(novedad|novedades|reciente|última|ultima|noticias|lanzamiento|hoy|2025|2026|tendencia)\b/i.test(
      lower,
    );

  const tasks: Array<
    Promise<{ snippets: string[]; sources: WebSearchSource[] }>
  > = [
    fetchDuckDuckGo(query).catch(() => ({ snippets: [], sources: [] })),
    fetchWikipedia('es', query, keywords).catch(() => ({
      snippets: [],
      sources: [],
    })),
    fetchWikipedia('en', query, keywords).catch(() => ({
      snippets: [],
      sources: [],
    })),
  ];

  if (looksTechnicalWeb) {
    tasks.push(
      fetchMdnDocs(query, keywords).catch(() => ({ snippets: [], sources: [] })),
    );
    tasks.push(
      fetchNpmPackages(query, keywords).catch(() => ({
        snippets: [],
        sources: [],
      })),
    );
  }
  if (looksNewsOrLatest) {
    tasks.push(
      fetchGoogleNewsRss(query, keywords).catch(() => ({
        snippets: [],
        sources: [],
      })),
    );
  }

  const results = await Promise.all(tasks);

  const snippets: string[] = [];
  const seenUrls = new Set<string>();
  const webSources: WebSearchSource[] = [];

  for (const res of results) {
    for (const s of res.snippets) {
      if (s && snippets.length < 10) {
        snippets.push(s);
      }
    }
    for (const src of res.sources) {
      if (!src.url || !isSafeHttpUrl(src.url) || seenUrls.has(src.url)) {
        continue;
      }
      seenUrls.add(src.url);
      webSources.push({
        title: src.title.slice(0, 120),
        url: src.url,
      });
      if (webSources.length >= 8) {
        break;
      }
    }
  }

  return {
    query,
    snippets,
    webSources,
  };
}
