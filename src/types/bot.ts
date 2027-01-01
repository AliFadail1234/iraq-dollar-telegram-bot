export type ScraperMode = 'smart' | 'api' | 'http';

export interface MarketOption {
  id: string;
  label: string;
  keywords: string[];
  enabled: boolean;
  sampleBuy: string;
  sampleSell: string;
  isOfficial?: boolean;
}

export interface TimezoneOption {
  id: string;
  label: string;
  offsetHours: number; // Standard UTC offset in hours
}

export interface BotConfig {
  repoName: string;
  sourceUrl: string;
  customApiUrl: string;
  cssSelector: string;
  scraperMode: ScraperMode;
  timezone: string;
  morningTime: string; // HH:MM in local timezone
  eveningTime: string; // HH:MM in local timezone
  includeBothBuySell: boolean;
  trackChanges: boolean;
  sendOnError: boolean;
  showSourceLink: boolean;
  silentNightPost: boolean;
  messageTitle: string;
  messageTemplate: string;
  messageFooter: string;
  markets: MarketOption[];
}

export interface GeneratedFile {
  path: string;
  language: 'yaml' | 'python' | 'json' | 'markdown' | 'text' | 'env';
  description: string;
  content: string;
}

export interface InspectResult {
  ok: boolean;
  url: string;
  status?: number;
  contentType?: string;
  title?: string;
  isDynamicSpa?: boolean;
  hasNextData?: boolean;
  detectedRates: Array<{
    value: string;
    context: string;
  }>;
  detectedEndpoints: string[];
  detectedKeywords: string[];
  rawSnippet?: string;
  error?: string;
}

export const TIMEZONES: TimezoneOption[] = [
  { id: 'Asia/Baghdad', label: 'بغداد (UTC+3)', offsetHours: 3 },
  { id: 'Asia/Riyadh', label: 'الرياض (UTC+3)', offsetHours: 3 },
  { id: 'Asia/Damascus', label: 'دمشق (UTC+3)', offsetHours: 3 },
  { id: 'Asia/Amman', label: 'عمّان (UTC+3)', offsetHours: 3 },
  { id: 'Asia/Kuwait', label: 'الكويت (UTC+3)', offsetHours: 3 },
  { id: 'Europe/Istanbul', label: 'إسطنبول (UTC+3)', offsetHours: 3 },
  { id: 'Africa/Cairo', label: 'القاهرة (UTC+2)', offsetHours: 2 },
  { id: 'Asia/Dubai', label: 'دبي (UTC+4)', offsetHours: 4 },
  { id: 'UTC', label: 'التوقيت العالمي (UTC+0)', offsetHours: 0 },
];

export const DEFAULT_MARKETS: MarketOption[] = [
  {
    id: 'baghdad',
    label: 'بغداد – بورصة الكفاح',
    keywords: ['بغداد', 'الكفاح', 'الحارثية', 'baghdad', 'kifah', 'alkifah'],
    enabled: true,
    sampleBuy: '168,350',
    sampleSell: '168,400',
  },
  {
    id: 'erbil',
    label: 'أربيل',
    keywords: ['أربيل', 'اربيل', 'erbil'],
    enabled: true,
    sampleBuy: '168,450',
    sampleSell: '168,500',
  },
  {
    id: 'basra',
    label: 'البصرة',
    keywords: ['البصرة', 'بصرة', 'بصره', 'basra'],
    enabled: true,
    sampleBuy: '168,350',
    sampleSell: '168,450',
  },
  {
    id: 'sulaymaniyah',
    label: 'السليمانية',
    keywords: ['السليمانية', 'سليمانية', 'سليمانيه', 'sulaymaniyah', 'slemani'],
    enabled: true,
    sampleBuy: '168,500',
    sampleSell: '168,550',
  },
  {
    id: 'najaf',
    label: 'النجف',
    keywords: ['النجف', 'نجف', 'najaf'],
    enabled: false,
    sampleBuy: '168,350',
    sampleSell: '168,450',
  },
  {
    id: 'official',
    label: 'السعر الرسمي – البنك المركزي العراقي',
    keywords: ['الرسمي', 'المركزي', 'official', 'cbi', 'central bank'],
    enabled: true,
    sampleBuy: '152,000',
    sampleSell: '152,000',
    isOfficial: true,
  },
];

export const DEFAULT_TEMPLATE = `💵 <b>{title}</b>
📅 {date}
🕚 {period} | {time}
━━━━━━━━━━━━━━━━━━
📍 <b>أسعار البورصات المحلية</b>

{rates_block}
━━━━━━━━━━━━━━━━━━
🏦 <b>السعر الرسمي – البنك المركزي العراقي</b>
💰 {official_rate} دينار لكل 100 دولار
━━━━━━━━━━━━━━━━━━
📊 {footer}
@yt_ab3`;

export const DEFAULT_CONFIG: BotConfig = {
  repoName: 'iraq-dollar-telegram-bot',
  sourceUrl: 'https://iraqsm.com/fx?hl=ar-SA',
  customApiUrl: '',
  cssSelector: '',
  scraperMode: 'smart',
  timezone: 'Asia/Baghdad',
  morningTime: '09:00',
  eveningTime: '19:00',
  includeBothBuySell: true,
  trackChanges: false,
  sendOnError: true,
  showSourceLink: false,
  silentNightPost: false,
  messageTitle: 'نشرة أسعار صرف الدولار مقابل الدينار العراقي',
  messageTemplate: DEFAULT_TEMPLATE,
  messageFooter: 'الأسعار أعلاه لكل 100 دولار أمريكي.\n📢 تابعونا لمعرفة آخر تحديثات أسعار صرف الدولار في العراق.',
  markets: DEFAULT_MARKETS,
};

export const TEMPLATE_VARIABLES = [
  { token: '{title}', label: 'العنوان' },
  { token: '{period}', label: 'الفترة (صباحي/مسائي)' },
  { token: '{date}', label: 'التاريخ' },
  { token: '{time}', label: 'الوقت' },
  { token: '{rates_block}', label: 'البورصات المحلية' },
  { token: '{official_rate}', label: 'السعر الرسمي' },
  { token: '{change_summary}', label: 'التغيّر عن النشرة السابقة' },
  { token: '{footer}', label: 'التذييل' },
  { token: '{source_url}', label: 'رابط المصدر' },
];
