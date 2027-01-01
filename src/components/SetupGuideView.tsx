import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { BotConfig } from '../types/bot';
import { computeCronSchedule, formatArabic12Hour } from '../lib/cron';

interface SetupGuideViewProps {
  config: BotConfig;
  onDownloadZip: () => void;
}

export const SetupGuideView: React.FC<SetupGuideViewProps> = ({
  config,
  onDownloadZip,
}) => {
  const [copiedGit, setCopiedGit] = useState(false);
  const schedule = computeCronSchedule(config.timezone, config.morningTime, config.eveningTime);

  const gitCommands = `git init
git add .
git commit -m "إضافة بوت نشر سعر الدولار"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/${config.repoName}.git
git push -u origin main`;

  const copyGit = async () => {
    try {
      await navigator.clipboard.writeText(gitCommands);
      setCopiedGit(true);
      setTimeout(() => setCopiedGit(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const steps = [
    {
      num: '01',
      title: 'تحميل المستودع وفك الضغط',
      body: 'اضغط زر تحميل المستودع ZIP ثم فك الضغط داخل مجلد على جهازك. تأكد من إظهار الملفات المخفية لأن مجلد .github/workflows/dollar-bot.yml هو الذي يُفعّل الجدولة التلقائية على GitHub.',
    },
    {
      num: '02',
      title: 'إنشاء مستودع جديد على GitHub ورفع الملفات',
      body: 'افتح حسابك في GitHub وأنشئ مستودعاً باسم مقترح مطابق لإعداداتك (يفضّل أن يكون Public للحصول على تشغيل مجاني غير محدود). ارفع جميع الملفات عبر واجهة الويب أو عبر أوامر Git أدناه.',
      code: gitCommands,
    },
    {
      num: '03',
      title: 'إنشاء بوت تليجرام والحصول على التوكن',
      body: 'افتح تليجرام وابحث عن @BotFather ثم أرسل الأمر /newbot واتبع الخطوات لإنشاء البوت. انسخ قيمة Bot Token التي سيمنحك إياها، ثم أضف البوت مشرفاً (Admin) داخل قناتك أو مجموعتك مع صلاحية نشر الرسائل.',
    },
    {
      num: '04',
      title: 'معرفة TELEGRAM_CHAT_ID الخاص بالقناة',
      body: 'إذا كانت القناة عامة استخدم المعرّف بصيغة @channel_name. أما إذا كانت قناة خاصة أو مجموعة، أرسل أي رسالة فيها ثم افتح الرابط https://api.telegram.org/bot<TOKEN>/getUpdates داخل المتصفح وانسخ قيمة chat.id (تبدأ عادة بـ -100).',
    },
    {
      num: '05',
      title: 'إضافة الأسرار داخل GitHub Secrets',
      body: 'داخل مستودعك انتقل إلى Settings ثم Secrets and variables ثم Actions واضغط New repository secret لإضافة المتغيّرين أدناه.',
      table: [
        { name: 'TELEGRAM_BOT_TOKEN', value: 'التوكن من @BotFather' },
        { name: 'TELEGRAM_CHAT_ID', value: '@اسم_القناة أو الرقم مثل -1001234567890' },
        { name: 'CUSTOM_API_URL', value: 'اختياري: رابط JSON API مباشر إن توفر' },
      ],
    },
    {
      num: '06',
      title: 'التشغيل التجريبي والتأكد من الجدولة',
      body: `انتقل إلى تبويب Actions داخل المستودع، اختر "نشر أسعار الدولار على تليجرام"، واضغط Run workflow لاختبار الإرسال الفوري. بعد نجاح أول تجربة سيعمل البوت يومياً تلقائياً الساعة ${formatArabic12Hour(schedule.morningLocal)} (${schedule.morningUtc} UTC) والساعة ${formatArabic12Hour(schedule.eveningLocal)} (${schedule.eveningUtc} UTC).`,
    },
  ];

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#101828]">
            دليل الرفع والتشغيل على GitHub
          </h2>
          <p className="text-sm text-[#475467] mt-1">
            اتبع الخطوات التالية بالترتيب لتشغيل النشرة اليومية دون الحاجة لخادم مدفوع.
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadZip}
          className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium text-white bg-[#0F6B4F] hover:bg-[#0B523C] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          تحميل الحزمة ZIP
        </button>
      </div>

      <div className="bg-white border border-[#E4E7EC] rounded-xl divide-y divide-[#E4E7EC]">
        {steps.map((step) => (
          <div key={step.num} className="p-6 space-y-3">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-sm font-medium text-[#0F6B4F] tabular-nums shrink-0">
                {step.num}.
              </span>
              <h3 className="text-base font-semibold text-[#101828]">{step.title}</h3>
            </div>
            <p className="text-sm leading-relaxed text-[#475467] pr-8">
              {step.body}
            </p>

            {step.code ? (
              <div className="pr-8">
                <div className="relative">
                  <button
                    type="button"
                    onClick={copyGit}
                    className="absolute top-2.5 left-2.5 h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#E2E8F0] bg-[#1E293B] hover:bg-[#334155] rounded-md transition-colors"
                  >
                    {copiedGit ? (
                      <>
                        <Check className="w-3 h-3 text-[#34D399]" />
                        تم النسخ
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        نسخ
                      </>
                    )}
                  </button>
                  <pre
                    dir="ltr"
                    className="bg-[#0F172A] text-[#E2E8F0] rounded-lg p-4 overflow-x-auto font-mono text-xs leading-relaxed"
                  >
                    {step.code}
                  </pre>
                </div>
              </div>
            ) : null}

            {step.table ? (
              <div className="pr-8">
                <div className="border border-[#E4E7EC] rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[#475467]">
                      <tr>
                        <th className="text-right font-medium px-3.5 py-2">اسم السر (Name)</th>
                        <th className="text-right font-medium px-3.5 py-2">القيمة (Secret)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F2F4F7]">
                      {step.table.map((row) => (
                        <tr key={row.name}>
                          <td dir="ltr" className="px-3.5 py-2.5 font-mono text-xs text-[#0F6B4F] text-right">
                            {row.name}
                          </td>
                          <td className="px-3.5 py-2.5 text-[#344054]">{row.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 text-sm text-[#475467] leading-relaxed">
        <strong className="font-semibold text-[#101828]">ملاحظة تقنية مهمة:</strong>{' '}
        مواعيد <code dir="ltr" className="font-mono text-xs text-[#101828]">schedule.cron</code> داخل GitHub Actions تعتمد على توقيت UTC وقد تتأخر أحياناً من 2 إلى 10 دقائق في أوقات الذروة العالمية. وإذا غيّر موقع <span dir="ltr" className="font-mono text-xs">iraqsm.com/fx</span> طريقة عرض البيانات مستقبلاً، يحفظ البوت ملف تشخيص باسم <code dir="ltr" className="font-mono text-xs">debug_page.html</code> ويدعم تمرير <code dir="ltr" className="font-mono text-xs">CUSTOM_API_URL</code> دون إعادة برمجة المستودع.
      </div>
    </div>
  );
};
