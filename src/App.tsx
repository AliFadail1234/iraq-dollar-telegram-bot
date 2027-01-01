/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download } from 'lucide-react';
import { BotConfig, DEFAULT_CONFIG, InspectResult } from './types/bot';
import { computeCronSchedule, formatArabic12Hour } from './lib/cron';
import { generateRepositoryFiles } from './lib/repoGenerator';
import { downloadRepositoryZip } from './lib/zipExport';
import { ConfigView } from './components/ConfigView';
import { RepoExplorerView } from './components/RepoExplorerView';
import { PreviewTestView } from './components/PreviewTestView';
import { SetupGuideView } from './components/SetupGuideView';

type TabId = 'config' | 'files' | 'preview' | 'guide';

const STORAGE_KEY = 'dollar-bot-repo-config-v1';

const NAV_ITEMS: Array<{ id: TabId; label: string }> = [
  { id: 'config', label: 'الإعدادات' },
  { id: 'files', label: 'ملفات المستودع' },
  { id: 'preview', label: 'المعاينة والفحص' },
  { id: 'guide', label: 'دليل الرفع' },
];

function loadSavedConfig(): BotConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<BotConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      markets:
        Array.isArray(parsed.markets) && parsed.markets.length > 0
          ? parsed.markets
          : DEFAULT_CONFIG.markets,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('config');
  const [config, setConfig] = useState<BotConfig>(loadSavedConfig);
  const [downloading, setDownloading] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [inspectResult, setInspectResult] = useState<InspectResult | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore storage quota errors
    }
  }, [config]);

  const files = useMemo(() => generateRepositoryFiles(config), [config]);
  const schedule = useMemo(
    () => computeCronSchedule(config.timezone, config.morningTime, config.eveningTime),
    [config.timezone, config.morningTime, config.eveningTime]
  );

  const handleDownloadZip = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadRepositoryZip(config.repoName, files);
      setDownloadedNotice(true);
      setTimeout(() => setDownloadedNotice(false), 2600);
    } finally {
      setDownloading(false);
    }
  };

  const handleInspectUrl = async () => {
    if (!config.sourceUrl.trim() || inspecting) return;
    setInspecting(true);
    setInspectResult(null);
    try {
      const response = await fetch('/api/inspect-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: config.sourceUrl.trim() }),
      });
      const data = (await response.json()) as InspectResult;
      setInspectResult(data);
    } catch {
      setInspectResult({
        ok: false,
        url: config.sourceUrl.trim(),
        detectedRates: [],
        detectedEndpoints: [],
        detectedKeywords: [],
        error: 'تعذر الاتصال بخدمة الفحص المحلية. تأكد من تشغيل الخادم ثم أعد المحاولة.',
      });
    } finally {
      setInspecting(false);
    }
  };

  const handleReset = () => {
    setConfig(DEFAULT_CONFIG);
    setInspectResult(null);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#101828]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#E4E7EC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className="text-lg font-bold tracking-tight text-[#101828] whitespace-nowrap shrink-0 cursor-pointer"
          >
            مرصد الدولار
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#475467]" aria-label="التنقل الرئيسي">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    isActive
                      ? 'text-[#101828] border-[#0F6B4F]'
                      : 'text-[#475467] border-transparent hover:text-[#101828]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloading}
              className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium text-white bg-[#0F6B4F] hover:bg-[#0B523C] disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {downloadedNotice ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>تم التحميل</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>تحميل المستودع ZIP</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          className="md:hidden border-t border-[#F2F4F7] px-3 py-1.5 flex items-center gap-1 overflow-x-auto bg-white"
          aria-label="التنقل على الهاتف"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'bg-[#0F6B4F]/10 text-[#0F6B4F]'
                    : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Contextual Workspace Header (clean unboxed metadata) */}
        <div className="space-y-2 pb-6 border-b border-[#E4E7EC]">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#101828] [text-wrap:balance]">
            مستودع GitHub Action لنشر سعر الدولار على تليجرام
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[#475467]">
            <span dir="ltr" className="font-mono text-xs text-[#101828]">
              {config.sourceUrl}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              يومياً {formatArabic12Hour(schedule.morningLocal)} و{formatArabic12Hour(schedule.eveningLocal)} ({schedule.timezoneLabel})
            </span>
            <span aria-hidden="true">·</span>
            <span dir="ltr" className="font-mono text-xs text-[#667085] tabular-nums">
              {schedule.crons.map((c) => c.expression).join(' | ')} UTC
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{files.length} ملفات جاهزة</span>
          </div>
        </div>

        {activeTab === 'config' ? (
          <ConfigView
            config={config}
            onChange={setConfig}
            onReset={handleReset}
            inspectResult={inspectResult}
            inspecting={inspecting}
            onInspectUrl={handleInspectUrl}
          />
        ) : null}

        {activeTab === 'files' ? (
          <RepoExplorerView
            files={files}
            repoName={config.repoName}
            onDownloadZip={handleDownloadZip}
          />
        ) : null}

        {activeTab === 'preview' ? <PreviewTestView config={config} /> : null}

        {activeTab === 'guide' ? (
          <SetupGuideView config={config} onDownloadZip={handleDownloadZip} />
        ) : null}
      </main>

      <footer className="border-t border-[#E4E7EC] bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#667085]">
          <span>مرصد الدولار — توليد مستودع GitHub Actions وبوت تليجرام</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('files')}
              className="hover:text-[#101828] transition-colors"
            >
              تصفح الملفات
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className="hover:text-[#101828] transition-colors"
            >
              خطوات الرفع
            </button>
            <button
              type="button"
              onClick={handleDownloadZip}
              className="text-[#0F6B4F] font-medium hover:underline"
            >
              تحميل ZIP
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
