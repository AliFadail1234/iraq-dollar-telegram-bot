import React from 'react';
import { formatArabic12Hour } from '../lib/cron';

interface TelegramPreviewProps {
  messageHtml: string;
  period: 'morning' | 'evening';
  localTime: string;
  channelTitle?: string;
  silent?: boolean;
}

/**
 * Safely converts the small subset of Telegram HTML tags (<b>, <code>, <a>)
 * into React nodes without using dangerouslySetInnerHTML.
 */
function renderSafeTelegramHtml(input: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(<b>[\s\S]*?<\/b>|<code>[\s\S]*?<\/code>|<a\s+href="([^"]*)">[\s\S]*?<\/a>)/g;
  let lastIndex = 0;
  let key = 0;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(unescapeHtml(input.slice(lastIndex, match.index)));
    }

    const full = match[0];
    if (full.startsWith('<b>')) {
      const inner = full.slice(3, -4);
      tokens.push(
        <strong key={`b-${key++}`} className="font-semibold text-[#101828]">
          {unescapeHtml(inner)}
        </strong>
      );
    } else if (full.startsWith('<code>')) {
      const inner = full.slice(6, -7);
      tokens.push(
        <code
          key={`c-${key++}`}
          dir="ltr"
          className="font-mono text-[13px] tabular-nums bg-[#F2F4F7] text-[#0F6B4F] px-1.5 py-0.5 rounded"
        >
          {unescapeHtml(inner)}
        </code>
      );
    } else if (full.startsWith('<a ')) {
      const rawHref = match[2] || '#';
      const safeHref = rawHref.startsWith('https://') || rawHref.startsWith('http://') ? rawHref : '#';
      const innerMatch = />([\s\S]*?)<\/a>$/.exec(full);
      const inner = innerMatch ? innerMatch[1] : safeHref;
      tokens.push(
        <a
          key={`a-${key++}`}
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#0F6B4F] underline underline-offset-4 hover:text-[#0B523C]"
        >
          {unescapeHtml(inner)}
        </a>
      );
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    tokens.push(unescapeHtml(input.slice(lastIndex)));
  }

  return tokens;
}

function unescapeHtml(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

export const TelegramPreview: React.FC<TelegramPreviewProps> = ({
  messageHtml,
  period,
  localTime,
  channelTitle = 'قناة أسعار الدولار',
  silent = false,
}) => {
  const formattedTime = formatArabic12Hour(localTime);

  return (
    <div className="rounded-xl border border-[#D0D5DD] overflow-hidden bg-[#E7EBF0]">
      {/* Channel top chrome */}
      <div className="bg-[#FFFFFF] border-b border-[#E4E7EC] px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[#101828] truncate">
            {channelTitle}
          </div>
          <div className="text-xs text-[#667085] mt-0.5">
            {period === 'morning' ? 'النشرة الصباحية' : 'النشرة المسائية'}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="tabular-nums">{formattedTime}</span>
            {silent ? (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>إرسال صامت</span>
              </>
            ) : null}
          </div>
        </div>
        <span className="text-xs font-mono text-[#667085] whitespace-nowrap shrink-0">
          Telegram
        </span>
      </div>

      {/* Chat message area */}
      <div className="p-4 sm:p-5 bg-[radial-gradient(#cbd5e1_0.75px,transparent_0.75px)] [background-size:16px_16px]">
        <div className="bg-[#FFFFFF] rounded-xl rounded-tr-sm border border-[#E4E7EC] px-4 py-3.5 max-w-full">
          <div className="text-[13.5px] leading-[1.85] text-[#1D2939] whitespace-pre-line break-words">
            {renderSafeTelegramHtml(messageHtml)}
          </div>
          <div className="mt-3 pt-2 border-t border-[#F2F4F7] flex items-center justify-between gap-3 text-[11.5px] text-[#667085]">
            <span>بوت تلقائي عبر GitHub Actions</span>
            <span dir="ltr" className="font-mono tabular-nums">
              {localTime}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
