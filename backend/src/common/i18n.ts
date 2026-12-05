/**
 * Bilingual messages (English / Urdu). Every error the API returns carries a stable
 * `code` plus a `message` in the caller's language, so the apps can show it directly.
 */
export type Lang = 'en' | 'ur';

type Dict = Record<string, { en: string; ur: string }>;

export const MESSAGES: Dict = {
  INTERNAL_ERROR: { en: 'Something went wrong. Please try again.', ur: 'کچھ غلط ہو گیا۔ براہ کرم دوبارہ کوشش کریں۔' },
  VALIDATION_FAILED: { en: 'Some fields are missing or invalid.', ur: 'کچھ معلومات موجود نہیں یا غلط ہیں۔' },
  NOT_FOUND: { en: '{entity} not found.', ur: '{entity} نہیں ملا۔' },
  ALREADY_EXISTS: { en: '{entity} with this {field} already exists.', ur: 'اس {field} کے ساتھ {entity} پہلے سے موجود ہے۔' },
  UNAUTHORIZED: { en: 'Please log in again.', ur: 'براہ کرم دوبارہ لاگ اِن کریں۔' },
  FORBIDDEN: { en: 'You do not have permission for this action.', ur: 'آپ کو اس کام کی اجازت نہیں ہے۔' },
  OUT_OF_SCOPE: { en: 'This record is outside your area.', ur: 'یہ ریکارڈ آپ کے علاقے سے باہر ہے۔' },
  INVALID_CREDENTIALS: { en: 'Wrong username or password.', ur: 'یوزر نیم یا پاس ورڈ غلط ہے۔' },
  ACCOUNT_LOCKED: {
    en: 'Too many wrong attempts. Try again after {minutes} minutes.',
    ur: 'بہت زیادہ غلط کوششیں۔ {minutes} منٹ بعد دوبارہ کوشش کریں۔',
  },
  ACCOUNT_DISABLED: {
    en: 'Your account is not active. Please contact the admin.',
    ur: 'آپ کا اکاؤنٹ فعال نہیں ہے۔ براہ کرم ایڈمن سے رابطہ کریں۔',
  },
  DEVICE_MISMATCH: {
    en: 'This account is linked to another phone. Ask the admin to reset your device.',
    ur: 'یہ اکاؤنٹ کسی اور فون سے منسلک ہے۔ ایڈمن سے ڈیوائس ری سیٹ کروائیں۔',
  },
  DEVICE_REQUIRED: { en: 'Device information is missing.', ur: 'ڈیوائس کی معلومات موجود نہیں۔' },
  APP_UPDATE_REQUIRED: {
    en: 'Please update the app to version {min} or newer.',
    ur: 'براہ کرم ایپ کو ورژن {min} یا نئے ورژن پر اپ ڈیٹ کریں۔',
  },
  PASSWORD_CHANGE_REQUIRED: { en: 'Please set a new password first.', ur: 'پہلے نیا پاس ورڈ بنائیں۔' },
  WRONG_CURRENT_PASSWORD: { en: 'Current password is wrong.', ur: 'موجودہ پاس ورڈ غلط ہے۔' },
  WEAK_PASSWORD: {
    en: 'Password must be at least 8 characters and include a letter and a number.',
    ur: 'پاس ورڈ کم از کم 8 حروف کا ہو اور اس میں حرف اور ہندسہ دونوں ہوں۔',
  },
  ROLE_NOT_ALLOWED: { en: 'You cannot create or edit users with this role.', ur: 'آپ اس رول کے یوزر نہیں بنا سکتے۔' },
  HIERARCHY_INVALID: { en: '{detail}', ur: '{detail}' },
  OPENING_EXISTS: {
    en: 'An opening balance is already posted for this account.',
    ur: 'اس اکاؤنٹ کا اوپننگ بیلنس پہلے سے درج ہے۔',
  },
  PRICE_DATE_EXISTS: {
    en: 'A price for this product on this date already exists.',
    ur: 'اس تاریخ کے لیے اس پروڈکٹ کی قیمت پہلے سے موجود ہے۔',
  },
  IMPORT_HAS_ERRORS: {
    en: 'The file has {count} errors. Fix them and upload again.',
    ur: 'فائل میں {count} غلطیاں ہیں۔ درست کر کے دوبارہ اپ لوڈ کریں۔',
  },
  IMPORT_ALREADY_COMMITTED: { en: 'This import was already saved.', ur: 'یہ امپورٹ پہلے ہی محفوظ ہو چکی ہے۔' },
  IMPORT_BAD_FILE: { en: 'The file could not be read. Use the Excel template.', ur: 'فائل پڑھی نہیں جا سکی۔ ایکسل ٹیمپلیٹ استعمال کریں۔' },
  SETTING_UNKNOWN: { en: 'Unknown setting: {key}.', ur: 'نامعلوم سیٹنگ: {key}۔' },
  SETTING_INVALID: { en: 'Invalid value for setting {key}.', ur: 'سیٹنگ {key} کی ویلیو درست نہیں۔' },
  // Phase 2
  INSUFFICIENT_STOCK: {
    en: 'Not enough stock of {product} at {location}: need {need}, available {available}.',
    ur: '{location} پر {product} کا اسٹاک کم ہے: ضرورت {need}، موجود {available}۔',
  },
  BATCH_EXPIRY_MISMATCH: {
    en: 'Batch {batch} of {product} already exists with expiry {expiry}.',
    ur: '{product} کا بیچ {batch} پہلے سے میعاد {expiry} کے ساتھ موجود ہے۔',
  },
  INVALID_STATE: { en: 'This cannot be done while the {entity} is "{status}".', ur: '{entity} کی حالت "{status}" میں یہ کام نہیں ہو سکتا۔' },
  NO_PRICE: { en: 'No price is set for {product} on {date}.', ur: '{date} کو {product} کی قیمت درج نہیں۔' },
  QTY_EXCEEDS: { en: 'Quantity for {product} is more than remaining ({remaining}).', ur: '{product} کی مقدار باقی ({remaining}) سے زیادہ ہے۔' },
  CREDIT_LIMIT_BLOCKED: {
    en: 'Credit limit exceeded by Rs {over}. Receive a payment or raise the limit first.',
    ur: 'کریڈٹ لمٹ Rs {over} سے بڑھ گئی ہے۔ پہلے ادائیگی وصول کریں یا لمٹ بڑھائیں۔',
  },
  SAME_DEPOT: { en: 'Choose two different depots.', ur: 'دو مختلف ڈپو منتخب کریں۔' },
  EMPTY_LINES: { en: 'Add at least one item.', ur: 'کم از کم ایک آئٹم شامل کریں۔' },
  FILE_TYPE: { en: 'Only photos (JPG, PNG) or PDF up to 5 MB.', ur: 'صرف تصویر (JPG، PNG) یا PDF، زیادہ سے زیادہ 5 MB۔' },
  PROOF_REQUIRED: { en: 'Attach the slip or screenshot.', ur: 'سلپ یا اسکرین شاٹ لگائیں۔' },
  REASON_REQUIRED: { en: 'A reason is required.', ur: 'وجہ لکھنا ضروری ہے۔' },
  // Phase 4
  DAY_BLOCKED: {
    en: '{days} days are not settled with the distributor. Settle them before starting a new day.',
    ur: '{days} دن ڈسٹری بیوٹر کے ساتھ حساب نہیں ہوا۔ نیا دن شروع کرنے سے پہلے حساب کریں۔',
  },
  REMARKS_REQUIRED: {
    en: 'Yesterday is not settled. Write the reason to start today.',
    ur: 'پچھلے دن کا حساب نہیں ہوا۔ آج شروع کرنے کے لیے وجہ لکھیں۔',
  },
  NOT_YOUR_SHOP: { en: 'This shop belongs to another distributor.', ur: 'یہ دکان کسی اور ڈسٹری بیوٹر کی ہے۔' },
  BAD_NUMBER: { en: 'Document number does not belong to this phone.', ur: 'دستاویز نمبر اس فون کا نہیں ہے۔' },
  NOT_AUTHORISER: { en: 'This discount was not given in your name.', ur: 'یہ رعایت آپ کے نام پر نہیں دی گئی۔' },
  // Phase 5
  PENDING_DISCOUNTS: {
    en: '{n} ZM/SO discounts are still waiting for confirmation. Confirm or reject them first.',
    ur: '{n} ZM/SO رعایتیں ابھی تصدیق کی منتظر ہیں۔ پہلے ان کی تصدیق یا انکار کریں۔',
  },
  SAME_DISTRIBUTOR: { en: 'Choose two different distributors.', ur: 'دو مختلف ڈسٹری بیوٹر منتخب کریں۔' },
  SALESMAN_NOT_SETTLED: {
    en: '{name} has unsettled days or stock on the vehicle. Settle first.',
    ur: '{name} کے دن کا حساب باقی ہے یا گاڑی میں اسٹاک ہے۔ پہلے حساب کریں۔',
  },
};

/** Entity names used inside NOT_FOUND / ALREADY_EXISTS messages. */
export const ENTITY_NAMES: Dict = {
  user: { en: 'User', ur: 'یوزر' },
  ticket: { en: 'Ticket', ur: 'ٹکٹ' },
  report: { en: 'Report', ur: 'رپورٹ' },
  transfer: { en: 'Transfer', ur: 'ٹرانسفر' },
  role: { en: 'Role', ur: 'رول' },
  zone: { en: 'Zone', ur: 'زون' },
  depot: { en: 'Depot', ur: 'ڈپو' },
  distributor: { en: 'Distributor', ur: 'ڈسٹری بیوٹر' },
  route: { en: 'Route', ur: 'روٹ' },
  shop: { en: 'Shop', ur: 'دکان' },
  product: { en: 'Product', ur: 'پروڈکٹ' },
  import: { en: 'Import', ur: 'امپورٹ' },
  batch: { en: 'Batch', ur: 'بیچ' },
  scheme: { en: 'Scheme', ur: 'اسکیم' },
  order: { en: 'Order', ur: 'آرڈر' },
  dispatch: { en: 'Dispatch', ur: 'ڈسپیچ' },
  payment: { en: 'Payment', ur: 'ادائیگی' },
  claim: { en: 'Claim', ur: 'کلیم' },
  file: { en: 'File', ur: 'فائل' },
  plan: { en: 'Deposit plan', ur: 'ڈپازٹ پلان' },
  day: { en: 'Salesman day', ur: 'سیلز مین کا دن' },
  load: { en: 'Load sheet', ur: 'لوڈ شیٹ' },
  bill: { en: 'Bill', ur: 'بل' },
  discount: { en: 'Discount', ur: 'رعایت' },
  code: { en: 'code', ur: 'کوڈ' },
  username: { en: 'username', ur: 'یوزر نیم' },
};

export function pickLang(header?: string | null, fallback: Lang = 'en'): Lang {
  if (!header) return fallback;
  return header.toLowerCase().startsWith('ur') ? 'ur' : header.toLowerCase().startsWith('en') ? 'en' : fallback;
}

export function translate(code: string, lang: Lang, params: Record<string, unknown> = {}): string {
  const entry = MESSAGES[code] ?? MESSAGES.INTERNAL_ERROR;
  let text = entry[lang];
  for (const [k, v] of Object.entries(params)) {
    let value = String(v);
    if ((k === 'entity' || k === 'field') && ENTITY_NAMES[value]) value = ENTITY_NAMES[value][lang];
    text = text.split(`{${k}}`).join(value);
  }
  return text;
}
