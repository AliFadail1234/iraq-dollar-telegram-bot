import express from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fe80:') ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd')
    ) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      return isPrivateIp(normalized.slice(7));
    }
  }
  return false;
}

async function assertSafeUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('صيغة الرابط غير صالحة. يرجى إدخال رابط كامل يبدأ بـ https://');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('يُسمح فقط بروابط http:// أو https://');
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('لا يُسمح بفحص العناوين الداخلية أو المحلية.');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('لا يُسمح بفحص عناوين IP الخاصة.');
    }
    return parsed;
  }

  const addresses = await dns.lookup(host, { all: true });
  if (addresses.length === 0) {
    throw new Error('تعذر العثور على خادم الموقع المطلوب.');
  }
  for (const addr of addresses) {
    if (isPrivateIp(addr.address)) {
      throw new Error('يشير النطاق إلى عنوان شبكة خاص غير مسموح به.');
    }
  }
  return parsed;
}

function normalizeArabicDigits(text: string): string {
  const map: Record<string, string> = {
    '٠': '0',
    '١': '1',
    '٢': '2',
    '٣': '3',
    '٤': '4',
    '٥': '5',
    '٦': '6',
    '٧': '7',
    '٨': '8',
    '٩': '9',
    '٬': ',',
    '،': ',',
  };
  return text.replace(/[٠-٩٬،]/g, (ch) => map[ch] ?? ch);
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '128kb' }));

  app.post('/api/inspect-url', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ ok: false, url: rawUrl, error: 'يرجى إدخال رابط الموقع أولاً.' });
      return;
    }

    try {
      const safeUrl = await assertSafeUrl(rawUrl);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);

      let response: Response;
      try {
        response = await fetch(safeUrl.toString(), {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
            'Accept-Language': 'ar-IQ,ar;q=0.9,en-US;q=0.8,en;q=0.7',
          },
        });
      } finally {
        clearTimeout(timeout);
      }

      const contentType = response.headers.get('content-type') || '';
      const rawBody = (await response.text()).slice(0, 450_000);
      const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawBody);
      const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : undefined;

      const hasNextData = rawBody.includes('__NEXT_DATA__');
      const isDynamicSpa =
        hasNextData ||
        rawBody.includes('__NUXT__') ||
        rawBody.includes('id="root"') ||
        rawBody.includes('id="app"') ||
        rawBody.includes('_next/static') ||
        (!contentType.includes('application/json') &&
          rawBody.length > 0 &&
          stripHtmlTags(rawBody).length < 400);

      const normalizedText = normalizeArabicDigits(stripHtmlTags(rawBody));
      const fullNormalizedRaw = normalizeArabicDigits(rawBody);

      const keywordsList = [
        'بغداد',
        'الكفاح',
        'الحارثية',
        'أربيل',
        'اربيل',
        'البصرة',
        'السليمانية',
        'النجف',
        'المركزي',
        'الرسمي',
        'شراء',
        'بيع',
        'USD',
        'IQD',
      ];
      const detectedKeywords = keywordsList.filter((kw) =>
        fullNormalizedRaw.toLowerCase().includes(kw.toLowerCase())
      );

      // Extract potential Iraqi USD/IQD rate numbers (per $100)
      const rateMatches = Array.from(normalizedText.matchAll(/\b(1[2-9]\d[,.]?\d{3}|2[0-4]\d[,.]?\d{3})\b/g));
      const seenValues = new Set<string>();
      const detectedRates: Array<{ value: string; context: string }> = [];

      for (const match of rateMatches) {
        const value = match[1];
        const digitsOnly = value.replace(/[,.]/g, '');
        if (seenValues.has(digitsOnly)) continue;
        seenValues.add(digitsOnly);
        const start = Math.max(0, (match.index ?? 0) - 28);
        const end = Math.min(normalizedText.length, (match.index ?? 0) + value.length + 28);
        detectedRates.push({
          value,
          context: normalizedText.slice(start, end).trim(),
        });
        if (detectedRates.length >= 10) break;
      }

      // Discover API endpoints referenced inside inline scripts
      const endpointMatches = Array.from(
        rawBody.matchAll(/(?:https?:\/\/[^\s"'<>]+\/(?:api|fx|rates|currency|exchange)[^\s"'<>]*|\/api\/[a-zA-Z0-9_\-/?=&]+)/gi)
      );
      const detectedEndpoints = Array.from(
        new Set(endpointMatches.map((m) => m[0].replace(/\\u0026/g, '&')))
      ).slice(0, 6);

      res.json({
        ok: response.ok,
        url: safeUrl.toString(),
        status: response.status,
        contentType,
        title,
        isDynamicSpa,
        hasNextData,
        detectedRates,
        detectedEndpoints,
        detectedKeywords,
        rawSnippet: normalizedText.slice(0, 320),
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'انتهت مهلة الاتصال بالموقع (12 ثانية).'
            : err.message
          : 'حدث خطأ غير متوقع أثناء فحص الرابط.';
      res.status(200).json({
        ok: false,
        url: rawUrl,
        detectedRates: [],
        detectedEndpoints: [],
        detectedKeywords: [],
        error: message,
      });
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
