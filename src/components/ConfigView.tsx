import React, { useState } from 'react';
import {
  Check,
  Clock,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BotConfig,
  DEFAULT_TEMPLATE,
  InspectResult,
  ScraperMode,
  TEMPLATE_VARIABLES,
  TIMEZONES,
} from '../types/bot';
import { computeCronSchedule, formatArabic12Hour } from '../lib/cron';
import { renderPreviewMessage } from '../lib/repoGenerator';
import { TelegramPreview } from './TelegramPreview';

interface ConfigViewProps {
  config: BotConfig;
  onChange: (next: BotConfig) => void;
  onReset: () => void;
  inspectResult: InspectResult | null;
  inspecting: boolean;
  onInspectUrl: () => void;
}

const SCRAPER_MODES: Array<{ value: ScraperMode; label: string; hint: string }> = [
  {
    value: 'smart',
    label: 'تلقائي ذكي',
    hint: 'يحاول HTTP و JSON أولاً ثم يفتح Playwright Chromium لالتقاط التحديثات المباشرة (الأنسب لموقع iraqsm.com/fx).',
  },
  {
    value: 'api',
    label: 'API مباشر',
    hint: 'أسرع خيار إذا وفّرت رابط JSON API المباشر دون الحاجة لمتصفح.',
  },
  {
    value: 'http',
    label: 'HTTP ثابت',
    hint: 'خفيف وسريع للمواقع التي تعرض السعر مباشرة داخل كود HTML الأولي.',
  },
];

export const ConfigView: React.FC<ConfigViewProps> = ({
  config,
  onChange,
  onReset,
  inspectResult,
  inspecting,
  onInspectUrl,
}) => {
  const [previewPeriod, setPreviewPeriod] = useState<'morning' | 'evening'>('morning');
  const schedule = computeCronSchedule(config.timezone, config.morningTime, config.eveningTime);
  const previewMessage = renderPreviewMessage(config, previewPeriod);

  const update = <K extends keyof BotConfig>(key: K, value: BotConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  const toggleMarket = (id: string) => {
    update(
      'markets',
      config.markets.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m))
    );
  };

  const insertToken = (token: string) => {
    const sep = config.messageTemplate.endsWith('\n') || config.messageTemplate.length === 0 ? '' : ' ';
    update('messageTemplate', `${config.messageTemplate}${sep}${token}`);
  };

  const activeMode = SCRAPER_MODES.find((m) => m.value === config.scraperMode) ?? SCRAPER_MODES[0];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Right Column (in RTL): Form Controls */}
      <div className="lg:col-span-7 space-y-8">
        {/* Section 1: Source & Scraping */}
        <section className="bg-white border border-[#E4E7EC] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#F2F4F7]">
            <div>
              <h2 className="text-base font-semibold text-[#101828]">
                01. مصدر الأسعار وطريقة السحب
              </h2>
              <p className="text-sm text-[#475467] mt-1">
                اضبط رابط الموقع الذي ينشر سعر الدولار واختر محرك السحب المناسب للتحديثات المباشرة.
              </p>
            </div>
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475467] hover:text-[#101828] py-1.5 px-2.5 rounded-lg border border-[#E4E7EC] hover:bg-[#F9FAFB] transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              إعادة الافتراضي
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="sourceUrl" className="block text-sm font-medium text-[#344054] mb-1.5">
                رابط موقع أسعار الصرف
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="sourceUrl"
                  type="url"
                  dir="ltr"
                  value={config.sourceUrl}
                  onChange={(e) => update('sourceUrl', e.target.value)}
                  placeholder="https://iraqsm.com/fx?hl=ar-SA"
                  className="flex-1 min-w-0 h-10 px-3 text-sm font-mono bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
                />
                <button
                  type="button"
                  onClick={onInspectUrl}
                  disabled={inspecting || !config.sourceUrl.trim()}
                  className="h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-[#101828] hover:bg-[#1D2939] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {inspecting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                  فحص الموقع
                </button>
              </div>
            </div>

            <div className="sm:col-span-2">
              <span className="block text-sm font-medium text-[#344054] mb-2">
                محرك استخراج البيانات
              </span>
              <div className="inline-flex flex-wrap gap-1 p-1 bg-[#F2F4F7] rounded-lg w-full sm:w-auto">
                {SCRAPER_MODES.map((mode) => (
                  <button
                    key={mode.value}
                    type="button"
                    onClick={() => update('scraperMode', mode.value)}
                    className={`flex-1 sm:flex-none px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      config.scraperMode === mode.value
                        ? 'bg-white text-[#101828] shadow-sm'
                        : 'text-[#475467] hover:text-[#101828]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-[#667085] mt-2 leading-relaxed">{activeMode.hint}</p>
            </div>

            <div>
              <label htmlFor="repoName" className="block text-sm font-medium text-[#344054] mb-1.5">
                اسم المستودع على GitHub
              </label>
              <input
                id="repoName"
                type="text"
                dir="ltr"
                value={config.repoName}
                onChange={(e) => update('repoName', e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
              />
            </div>

            <div>
              <label htmlFor="customApiUrl" className="block text-sm font-medium text-[#344054] mb-1.5">
                رابط JSON API مباشر (اختياري)
              </label>
              <input
                id="customApiUrl"
                type="url"
                dir="ltr"
                value={config.customApiUrl}
                onChange={(e) => update('customApiUrl', e.target.value)}
                placeholder="https://iraqsm.com/api/fx"
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="cssSelector" className="block text-sm font-medium text-[#344054] mb-1.5">
                محدد CSS مخصص (اختياري)
              </label>
              <input
                id="cssSelector"
                type="text"
                dir="ltr"
                value={config.cssSelector}
                onChange={(e) => update('cssSelector', e.target.value)}
                placeholder=".fx-table, table, [data-rate]"
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
              />
            </div>
          </div>

          {/* Live URL Inspection Output */}
          {inspectResult ? (
            <div className="pt-4 border-t border-[#E4E7EC] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium text-[#101828]">
                  نتيجة فحص الرابط المباشر
                </span>
                <span className="text-xs text-[#475467] tabular-nums">
                  {inspectResult.ok
                    ? `استجابة HTTP ${inspectResult.status}`
                    : 'تعذر الوصول المباشر من الخادم'}
                </span>
              </div>

              {inspectResult.error ? (
                <p className="text-xs text-[#B42318] leading-relaxed bg-[#FEF3F2] border border-[#FECDCA] rounded-lg p-3">
                  {inspectResult.error} — يمكنك الاعتماد على الوضع التلقائي الذكي (Playwright) داخل GitHub Actions حيث يعمل بمتصفح Chromium حقيقي.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs text-[#344054] bg-[#F9FAFB] border border-[#E4E7EC] rounded-lg p-3.5">
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {inspectResult.title ? (
                      <span>
                        العنوان: <strong className="font-semibold text-[#101828]">{inspectResult.title}</strong>
                      </span>
                    ) : null}
                    <span>
                      طبيعة الصفحة:{' '}
                      <strong className="font-semibold text-[#101828]">
                        {inspectResult.isDynamicSpa
                          ? 'تفاعلية (JavaScript / SPA — يُنصح بوضع Playwright)'
                          : 'HTML قياسية'}
                      </strong>
                    </span>
                    {inspectResult.hasNextData ? (
                      <span className="text-[#0F6B4F] font-medium">يتضمن __NEXT_DATA__</span>
                    ) : null}
                  </div>

                  {inspectResult.detectedRates.length > 0 ? (
                    <div>
                      <div className="font-medium text-[#101828] mb-1">
                        أرقام أسعار مرصودة في HTML الأولي:
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums text-[#0F6B4F]" dir="ltr">
                        {inspectResult.detectedRates.map((r) => (
                          <span key={r.value}>{r.value}</span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[#475467]">
                      لم تظهر أرقام الأسعار داخل HTML الأولي لأن الصفحة تحمّلها عبر JavaScript أو بث حي — وهذا متوقع، لذلك تم تفعيل <strong className="font-semibold text-[#101828]">Playwright + التقاط XHR JSON</strong> تلقائياً في المستودع.
                    </div>
                  )}

                  {inspectResult.detectedEndpoints.length > 0 ? (
                    <div>
                      <div className="font-medium text-[#101828] mb-1">روابط API محتملة مكتشفة:</div>
                      <div className="space-y-1">
                        {inspectResult.detectedEndpoints.map((ep) => (
                          <div key={ep} className="flex items-center justify-between gap-2 bg-white border border-[#E4E7EC] rounded px-2.5 py-1">
                            <code dir="ltr" className="font-mono text-[11.5px] text-[#344054] truncate">
                              {ep}
                            </code>
                            <button
                              type="button"
                              onClick={() => update('customApiUrl', ep.startsWith('http') ? ep : new URL(ep, config.sourceUrl).toString())}
                              className="text-[11px] font-medium text-[#0F6B4F] hover:underline whitespace-nowrap shrink-0"
                            >
                              اعتماد
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}
        </section>

        {/* Section 2: Daily Schedule */}
        <section className="bg-white border border-[#E4E7EC] rounded-xl p-6 space-y-5">
          <div className="pb-4 border-b border-[#F2F4F7]">
            <h2 className="text-base font-semibold text-[#101828]">
              02. جدولة النشر اليومية
            </h2>
            <p className="text-sm text-[#475467] mt-1">
              حدد التوقيت المحلي لنشرتي الصباح والمساء، وسيتم تحويلهما تلقائياً إلى تعبير cron بتوقيت UTC في ملف GitHub Actions.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="timezone" className="block text-sm font-medium text-[#344054] mb-1.5">
                المنطقة الزمنية
              </label>
              <select
                id="timezone"
                value={config.timezone}
                onChange={(e) => update('timezone', e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz.id} value={tz.id}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="morningTime" className="block text-sm font-medium text-[#344054] mb-1.5">
                النشرة الصباحية
              </label>
              <input
                id="morningTime"
                type="time"
                dir="ltr"
                value={config.morningTime}
                onChange={(e) => update('morningTime', e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
              />
            </div>

            <div>
              <label htmlFor="eveningTime" className="block text-sm font-medium text-[#344054] mb-1.5">
                النشرة المسائية
              </label>
              <input
                id="eveningTime"
                type="time"
                dir="ltr"
                value={config.eveningTime}
                onChange={(e) => update('eveningTime', e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
              />
            </div>
          </div>

          <div className="divide-y divide-[#F2F4F7] border border-[#E4E7EC] rounded-lg bg-[#F9FAFB]">
            {schedule.crons.map((item) => (
              <div
                key={item.expression}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <div className="flex items-center gap-2 text-[#101828]">
                  <Clock className="w-4 h-4 text-[#667085]" />
                  <span className="font-medium">{item.label}</span>
                  <span className="text-[#667085]" aria-hidden="true">·</span>
                  <span className="text-[#475467] tabular-nums">
                    {formatArabic12Hour(item.localTime)} محلياً
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-[#667085] tabular-nums" dir="ltr">
                    {item.utcTime}
                  </span>
                  <code
                    dir="ltr"
                    className="font-mono tabular-nums text-[#0F6B4F] bg-white border border-[#E4E7EC] px-2 py-0.5 rounded"
                  >
                    {item.expression}
                  </code>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <ToggleRow
              checked={config.trackChanges}
              onChange={(v) => update('trackChanges', v)}
              title="تتبع التغيّر عن النشرة السابقة"
              description="يعرض سهم ارتفاع/انخفاض والفارق بالدينار."
            />
            <ToggleRow
              checked={config.sendOnError}
              onChange={(v) => update('sendOnError', v)}
              title="إرسال تنبيه عند تعذر الجلب"
              description="يرسل إشعاراً صامتاً في حال تغيّر هيكل الموقع."
            />
            <ToggleRow
              checked={config.silentNightPost}
              onChange={(v) => update('silentNightPost', v)}
              title="إرسال النشرة المسائية بصمت"
              description="بدون صوت إشعار للمشتركين بعد 6 مساءً."
            />
            <ToggleRow
              checked={config.includeBothBuySell}
              onChange={(v) => update('includeBothBuySell', v)}
              title="إظهار سعري الشراء والبيع"
              description="يعرض السعرين جنباً إلى جنب لكل بورصة."
            />
          </div>
        </section>

        {/* Section 3: Iraqi Markets */}
        <section className="bg-white border border-[#E4E7EC] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#F2F4F7]">
            <div>
              <h2 className="text-base font-semibold text-[#101828]">
                03. الأسواق والمحافظات المشمولة
              </h2>
              <p className="text-sm text-[#475467] mt-1">
                اختر البورصات والأسعار التي يبحث عنها السكربت داخل صفحة <span dir="ltr" className="font-mono text-xs">iraqsm.com/fx</span>.
              </p>
            </div>
            <span className="text-xs text-[#667085] tabular-nums">
              {config.markets.filter((m) => m.enabled).length} من {config.markets.length} مفعّل
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {config.markets.map((market) => (
              <button
                key={market.id}
                type="button"
                onClick={() => toggleMarket(market.id)}
                className={`flex items-center justify-between gap-3 px-3.5 py-3 rounded-lg border text-right transition-colors ${
                  market.enabled
                    ? 'border-[#0F6B4F] bg-[#0F6B4F]/[0.04] text-[#101828]'
                    : 'border-[#E4E7EC] bg-white text-[#475467] hover:bg-[#F9FAFB]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{market.label}</div>
                  <div className="text-xs text-[#667085] truncate mt-0.5">
                    {market.keywords.slice(0, 3).join(' · ')}
                  </div>
                </div>
                <span
                  className={`w-5 h-5 rounded flex items-center justify-center shrink-0 border transition-colors ${
                    market.enabled
                      ? 'bg-[#0F6B4F] border-[#0F6B4F] text-white'
                      : 'bg-white border-[#D0D5DD]'
                  }`}
                >
                  {market.enabled ? <Check className="w-3.5 h-3.5" /> : null}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Section 4: Telegram Message Template */}
        <section className="bg-white border border-[#E4E7EC] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#F2F4F7]">
            <div>
              <h2 className="text-base font-semibold text-[#101828]">
                04. قالب رسالة التليجرام
              </h2>
              <p className="text-sm text-[#475467] mt-1">
                خصّص صياغة المنشور اليومي وأدرج المتغيرات الديناميكية بنقرة واحدة.
              </p>
            </div>
            <button
              type="button"
              onClick={() => update('messageTemplate', DEFAULT_TEMPLATE)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475467] hover:text-[#101828] py-1.5 px-2.5 rounded-lg border border-[#E4E7EC] hover:bg-[#F9FAFB] transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              استعادة القالب
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="messageTitle" className="block text-sm font-medium text-[#344054] mb-1.5">
                عنوان النشرة
              </label>
              <input
                id="messageTitle"
                type="text"
                value={config.messageTitle}
                onChange={(e) => update('messageTitle', e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label htmlFor="messageTemplate" className="text-sm font-medium text-[#344054]">
                  نص القالب (يدعم وسوم HTML للتليجرام)
                </label>
                <span className="text-xs text-[#667085]">
                  اضغط لإدراج متغير
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {TEMPLATE_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() => insertToken(v.token)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#344054] bg-[#F2F4F7] hover:bg-[#E4E7EC] rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    {v.label}
                  </button>
                ))}
              </div>
              <textarea
                id="messageTemplate"
                rows={7}
                value={config.messageTemplate}
                onChange={(e) => update('messageTemplate', e.target.value)}
                className="w-full p-3 text-sm leading-relaxed font-mono bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label htmlFor="messageFooter" className="block text-sm font-medium text-[#344054] mb-1.5">
                  التذييل
                </label>
                <input
                  id="messageFooter"
                  type="text"
                  value={config.messageFooter}
                  onChange={(e) => update('messageFooter', e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F6B4F]/20 focus:border-[#0F6B4F]"
                />
              </div>
              <ToggleRow
                checked={config.showSourceLink}
                onChange={(v) => update('showSourceLink', v)}
                title="إرفاق رابط المصدر المباشر"
                description="يضيف رابطاً قابلاً للنقر أسفل المنشور."
              />
            </div>
          </div>
        </section>
      </div>

      {/* Left Column (in RTL): Sticky Live Telegram Preview */}
      <aside className="lg:col-span-5 lg:sticky lg:top-6 space-y-5">
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-[#101828]">
              معاينة النشرة على تليجرام
            </h3>
            <div className="inline-flex p-0.5 bg-[#F2F4F7] rounded-lg">
              <button
                type="button"
                onClick={() => setPreviewPeriod('morning')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  previewPeriod === 'morning'
                    ? 'bg-white text-[#101828] shadow-sm'
                    : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                {formatArabic12Hour(config.morningTime)}
              </button>
              <button
                type="button"
                onClick={() => setPreviewPeriod('evening')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  previewPeriod === 'evening'
                    ? 'bg-white text-[#101828] shadow-sm'
                    : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                {formatArabic12Hour(config.eveningTime)}
              </button>
            </div>
          </div>

          <TelegramPreview
            messageHtml={previewMessage}
            period={previewPeriod}
            localTime={previewPeriod === 'morning' ? config.morningTime : config.eveningTime}
            silent={previewPeriod === 'evening' && config.silentNightPost}
          />

          <p className="text-xs text-[#667085] leading-relaxed">
            الأرقام المعروضة في المعاينة هي نموذج توضيحي للتنسيق فقط. عند رفع المستودع على GitHub سيجلب البوت الأسعار الفعلية مباشرة من{' '}
            <a
              href={config.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#0F6B4F] hover:underline inline-flex items-center gap-0.5"
            >
              <span>iraqsm.com/fx</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            .
          </p>
        </div>

        {/* Summary checklist of what's inside the generated repo */}
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#101828]">
            <SlidersHorizontal className="w-4 h-4 text-[#0F6B4F]" />
            <span>ملخص الحزمة الجاهزة للرفع</span>
          </div>
          <dl className="divide-y divide-[#F2F4F7] text-sm">
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="text-[#475467]">ملف الجدولة</dt>
              <dd dir="ltr" className="font-mono text-xs text-[#101828]">
                .github/workflows/dollar-bot.yml
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="text-[#475467]">التوقيت المعتمد</dt>
              <dd className="text-[#101828] tabular-nums">{schedule.timezoneLabel}</dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="text-[#475467]">المحرك</dt>
              <dd className="text-[#101828]">{activeMode.label}</dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="text-[#475467]">المتغيرات السرية المطلوبة</dt>
              <dd dir="ltr" className="font-mono text-xs text-[#101828]">
                TELEGRAM_BOT_TOKEN · CHAT_ID
              </dd>
            </div>
          </dl>
        </div>
      </aside>
    </div>
  );
};

interface ToggleRowProps {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  description: string;
}

const ToggleRow: React.FC<ToggleRowProps> = ({ checked, onChange, title, description }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`w-full text-right flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border transition-colors ${
      checked
        ? 'border-[#0F6B4F]/40 bg-[#0F6B4F]/[0.03]'
        : 'border-[#E4E7EC] bg-white hover:bg-[#F9FAFB]'
    }`}
  >
    <div className="min-w-0">
      <div className="text-sm font-medium text-[#101828]">{title}</div>
      <div className="text-xs text-[#667085] mt-0.5">{description}</div>
    </div>
    <span
      className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
        checked ? 'bg-[#0F6B4F] justify-start' : 'bg-[#D0D5DD] justify-end'
      }`}
    >
      <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
    </span>
  </button>
);
