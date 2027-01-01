import React, { useState } from 'react';
import { Check, Copy, Download, FileCode2, FileJson, FileText } from 'lucide-react';
import { GeneratedFile } from '../types/bot';
import { downloadSingleFile } from '../lib/zipExport';

interface RepoExplorerViewProps {
  files: GeneratedFile[];
  repoName: string;
  onDownloadZip: () => void;
}

function fileIcon(language: GeneratedFile['language']) {
  if (language === 'json') return <FileJson className="w-4 h-4 text-[#667085] shrink-0" />;
  if (language === 'python' || language === 'yaml')
    return <FileCode2 className="w-4 h-4 text-[#667085] shrink-0" />;
  return <FileText className="w-4 h-4 text-[#667085] shrink-0" />;
}

export const RepoExplorerView: React.FC<RepoExplorerViewProps> = ({
  files,
  repoName,
  onDownloadZip,
}) => {
  const [activePath, setActivePath] = useState<string>(files[0]?.path ?? '');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const activeFile = files.find((f) => f.path === activePath) ?? files[0];
  const lines = activeFile ? activeFile.content.split('\n') : [];

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard fallback ignored if blocked in iframe
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#101828]">
            ملفات المستودع الكامل
          </h2>
          <p className="text-sm text-[#475467] mt-0.5">
            تتحدث جميع الملفات تلقائياً مع أي تغيير في الإعدادات ·{' '}
            <span dir="ltr" className="font-mono text-xs text-[#101828]">
              {repoName}/
            </span>{' '}
            ({files.length} ملفات)
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadZip}
          className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium text-white bg-[#0F6B4F] hover:bg-[#0B523C] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          تحميل جميع الملفات ZIP
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#E4E7EC] rounded-xl overflow-hidden bg-white">
        {/* File Tree */}
        <aside className="lg:col-span-4 xl:col-span-3 border-b lg:border-b-0 lg:border-l border-[#E4E7EC] bg-[#F9FAFB] p-3">
          <div className="text-xs font-medium text-[#667085] px-2.5 py-2 mb-1 flex items-center justify-between">
            <span>هيكل المشروع</span>
            <span className="tabular-nums">{files.length}</span>
          </div>
          <nav className="space-y-0.5" aria-label="ملفات المستودع">
            {files.map((file) => {
              const isSelected = activeFile?.path === file.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setActivePath(file.path)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors ${
                    isSelected
                      ? 'bg-white text-[#101828] font-medium border border-[#E4E7EC]'
                      : 'text-[#475467] hover:bg-white/70 hover:text-[#101828] border border-transparent'
                  }`}
                  dir="ltr"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {fileIcon(file.language)}
                    <span className="font-mono text-xs truncate">{file.path}</span>
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Code Viewer */}
        {activeFile ? (
          <div className="lg:col-span-8 xl:col-span-9 flex flex-col min-w-0 bg-[#0F172A]">
            <div className="px-4 py-3 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-3 bg-[#111C31]">
              <div className="min-w-0">
                <div dir="ltr" className="font-mono text-sm text-[#F8FAFC] truncate text-right">
                  {activeFile.path}
                </div>
                <div className="text-xs text-[#94A3B8] mt-0.5">
                  {activeFile.description} ·{' '}
                  <span className="tabular-nums">{lines.length} سطر</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#E2E8F0] bg-[#1E293B] hover:bg-[#334155] rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedPath === activeFile.path ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#34D399]" />
                      تم النسخ
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      نسخ
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => downloadSingleFile(activeFile)}
                  className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#E2E8F0] bg-[#1E293B] hover:bg-[#334155] rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  تنزيل الملف
                </button>
              </div>
            </div>

            <div className="overflow-auto max-h-[640px] code-scroll p-4" dir="ltr">
              <table className="w-full border-collapse font-mono text-[12.5px] leading-[1.7] text-[#E2E8F0]">
                <tbody>
                  {lines.map((line, index) => (
                    <tr key={index} className="hover:bg-[#1E293B]/60">
                      <td className="select-none text-right pr-4 pl-1 text-[#64748B] tabular-nums align-top w-12">
                        {index + 1}
                      </td>
                      <td className="whitespace-pre text-left align-top">{line || ' '}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
