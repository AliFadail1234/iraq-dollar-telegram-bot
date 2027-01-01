import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { BotConfig } from '../types/bot';
import { formatArabic12Hour } from '../lib/cron';
import { renderPreviewMessage } from '../lib/repoGenerator';
import { TelegramPreview } from './TelegramPreview';

interface PreviewTestViewProps {
  config: BotConfig;
}

const SAMPLE_PASTE = `بورصة الكفاح بغداد
الشراء 150,250  البيع 151,250
أربيل
150400 - 151400
البصرة
150,500 / 151,500
السعر الرسمي البنك المركزي 132,000`;

function normalizeDigits(input: string): string {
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
  return input.replace(/[٠-٩٬،]/g, (c) => map[c] ?? c);
}

export const PreviewTestView: React.FC<PreviewTestViewProps> = ({ config }) => {
  const [sampleInput, setSampleInput] = useState(SAMPLE_PASTE);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const morningHtml = useMemo(() => renderPreviewMessage(config, 'morning'), [config]);
  const eveningHtml = useMemo(() => renderPreviewMessage(config, 'evening'), [config]);

  const parsedPreview = useMemo(() => {
    const lines = normalizeDigits(sampleInput)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const enabledMarkets = config.markets.filter((m) => m.enabled);
    const results: Array<{ label: string; buy: string; sell: string }> = [];

    for (const market of enabledMarkets) {
      let matched = false;
      for (let i = 0; i < lines.length; i++) {
        const lower = lines[i].toLowerCase();
        if (!market.keywords.some((kw) => lower.includes(kw.toLowerCase()))) continue;
        const window = lines.slice(i, i + 3).join(' ');
        const nums = Array.from(window.matchAll(/\b(1\d{2}[,.]?\d{3}|2\d{2}[,.]?\d{3})\b/g)).map(
          (m) => Number(m[1].replace(/[,.]/g, ''))
        );
        const valid = nums.filter((n) => n >= 100000 && n <= 250000);
        if (valid.length === 0) continue;

        if (valid.length >= 2 && Math.abs(valid[1] - valid[0]) <= 5000) {
          const low = Math.min(valid[0], valid[1]);
          const high = Math.max(valid[0], valid[1]);
          results.push({
            label: market.label,
            buy: low.toLocaleString('en-US'),
            sell: high.toLocaleString('en-US'),
          });
        } else {
          results.push({
            label: market.label,
            buy: valid[0].toLocaleString('en-US'),
            sell: valid[0].toLocaleString('en-US'),
          });
        }
        matched = true;
        break;
      }
      if (!matched) {
        results.push({ label: market.label, buy: '—', sell: '—' });
      }
    }
    return results;
  }, [sampleInput, config.markets]);

  const curlCommand = `curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/sendMessage" \\
  -H "Content-Type: application/json" \\
  -d '{
    "chat_id": "<TELEGRAM_CHAT_ID>",
    "text": "اختبار نجاح ربط بوت نشر سعر الدولار عبر GitHub Actions",
    "parse_mode": "HTML"
  }'`;

  const copyCurl = async () => {
    try {
      await navigator.clipboard.writeText(curlCommand);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-8">
      {/* Side by side morning / evening preview */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-[#101828]">
            مقارنة النشرة الصباحية والمسائية
          </h2>
          <p className="text-sm text-[#475467] mt-0.5">
            هكذا ستظهر الرسالتان تلقائياً في قناتك على تليجرام كل يوم بتوقيت {config.timezone}.
          </p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-2">
            <div className="text-sm font-medium text-[#344054] tabular-nums">
              النشرة الأولى · الساعة {formatArabic12Hour(config.morningTime)}
            </div>
            <TelegramPreview
              messageHtml={morningHtml}
              period="morning"
              localTime={config.morningTime}
            />
          </div>
          <div className="space-y-2">
            <div className="text-sm font-medium text-[#344054] tabular-nums">
              النشرة الثانية · الساعة {formatArabic12Hour(config.eveningTime)}
            </div>
            <TelegramPreview
              messageHtml={eveningHtml}
              period="evening"
              localTime={config.eveningTime}
              silent={config.silentNightPost}
            />
          </div>
        </div>
      </section>

      {/* Interactive extractor sandbox */}
      <section className="bg-white border border-[#E4E7EC] rounded-xl p-6 space-y-5">
        <div className="pb-4 border-b border-[#F2F4F7]">
          <h3 className="text-base font-semibold text-[#101828]">
            مختبر استخراج الأسعار
          </h3>
          <p className="text-sm text-[#475467] mt-1">
            انسخ أي جزء من نص أو JSON من موقع <span dir="ltr" className="font-mono text-xs">iraqsm.com/fx</span> والصقه هنا للتأكد من أن منطق الاستخراج يلتقط كل محافظة بدقة.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div>
            <label htmlFor="sampleText" className="block text-sm font-medium text-[#344054] mb-1.5">
              النص أو البيانات الخام
            </label>
            <textarea
              id="sampleText"
              rows={8}
              value={sampleInput}
              onChange={(e) => setSampleInput(e.target.value)}
              className="w-full p-3 text-sm leading-relaxed font-mono bg-[#F9FAFB] border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
            />
          </div>

          <div>
            <div className="text-sm font-medium text-[#344054] mb-1.5">
              الأسعار المستخرجة تلقائياً
            </div>
            <div className="border border-[#E4E7EC] rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[#475467]">
                  <tr>
                    <th className="text-right font-medium px-3.5 py-2.5">السوق</th>
                    <th className="text-left font-medium px-3.5 py-2.5">الشراء</th>
                    <th className="text-left font-medium px-3.5 py-2.5">البيع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F4F7]">
                  {parsedPreview.map((row) => (
                    <tr key={row.label} className="hover:bg-[#F9FAFB]">
                      <td className="px-3.5 py-2.5 text-[#101828]">{row.label}</td>
                      <td dir="ltr" className="px-3.5 py-2.5 text-left font-mono tabular-nums text-[#344054]">
                        {row.buy}
                      </td>
                      <td dir="ltr" className="px-3.5 py-2.5 text-left font-mono tabular-nums text-[#0F6B4F] font-medium">
                        {row.sell}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Safe curl check command */}
      <section className="bg-white border border-[#E4E7EC] rounded-xl p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#101828]">
              أمر فحص بوت تليجرام من جهازك (اختياري)
            </h3>
            <p className="text-sm text-[#475467] mt-0.5">
              لا تقم بإدخال التوكن في هذه الصفحة — استخدمه مباشرة في GitHub Secrets أو هذا الأمر المحلي للتأكد من الصلاحيات.
            </p>
          </div>
          <button
            type="button"
            onClick={copyCurl}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#344054] bg-[#F2F4F7] hover:bg-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {copiedCurl ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#0F6B4F]" />
                تم النسخ
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                نسخ الأمر
              </>
            )}
          </button>
        </div>
        <pre
          dir="ltr"
          className="bg-[#0F172A] text-[#E2E8F0] rounded-lg p-4 overflow-x-auto font-mono text-xs leading-relaxed"
        >
          {curlCommand}
        </pre>
      </section>
    </div>
  );
};
