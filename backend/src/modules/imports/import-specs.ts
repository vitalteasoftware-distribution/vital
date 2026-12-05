import { ImportType } from './import-job.entity';

export interface ColumnSpec {
  key: string;
  required?: boolean;
  type?: 'text' | 'number' | 'int';
  allowed?: string[];
  en: string;
  ur: string;
}

/** Fixed Excel templates (SRS 11.8). Column keys are the header row of the sheet. */
export const IMPORT_SPECS: Record<ImportType, { title: string; needsCutoff: boolean; columns: ColumnSpec[] }> = {
  shops: {
    title: 'Shops and opening balances',
    needsCutoff: true,
    columns: [
      { key: 'distributor_code', required: true, en: 'Distributor code (must exist)', ur: 'ڈسٹری بیوٹر کوڈ (پہلے سے موجود)' },
      { key: 'route_code', en: 'Route / Area code (created if new)', ur: 'روٹ / ایریا کوڈ (نیا ہو تو بن جائے گا)' },
      { key: 'shop_code', en: 'Shop code (leave empty to auto-number)', ur: 'دکان کوڈ (خالی چھوڑیں تو خود بنے گا)' },
      { key: 'shop_name', required: true, en: 'Shop name', ur: 'دکان کا نام' },
      { key: 'shop_name_urdu', en: 'Shop name in Urdu', ur: 'دکان کا نام اردو میں' },
      { key: 'owner_name', en: 'Owner name', ur: 'مالک کا نام' },
      { key: 'phone', en: 'Phone', ur: 'فون' },
      { key: 'whatsapp', en: 'WhatsApp number', ur: 'واٹس ایپ نمبر' },
      { key: 'address', en: 'Address', ur: 'پتہ' },
      { key: 'category', allowed: ['wholesale', 'retail', 'hotel', 'other'], en: 'wholesale / retail / hotel / other', ur: 'ہول سیل / ریٹیل / ہوٹل / دیگر' },
      { key: 'opening_balance', type: 'number', en: 'Opening balance in Rs (amount the shop owes)', ur: 'اوپننگ بیلنس روپے میں (دکان کے ذمے رقم)' },
    ],
  },
  distributor_balances: {
    title: 'Distributor opening balances',
    needsCutoff: true,
    columns: [
      { key: 'distributor_code', required: true, en: 'Distributor code (must exist)', ur: 'ڈسٹری بیوٹر کوڈ (پہلے سے موجود)' },
      { key: 'opening_balance', required: true, type: 'number', en: 'Rs owed to company (negative = advance)', ur: 'کمپنی کے ذمے رقم روپے میں (منفی = ایڈوانس)' },
    ],
  },
  products: {
    title: 'Products and prices',
    needsCutoff: false,
    columns: [
      { key: 'code', required: true, en: 'Product code', ur: 'پروڈکٹ کوڈ' },
      { key: 'name_en', required: true, en: 'Name (English)', ur: 'نام (انگریزی)' },
      { key: 'name_ur', en: 'Name (Urdu)', ur: 'نام (اردو)' },
      { key: 'outer_unit', required: true, allowed: ['carton', 'bag'], en: 'carton / bag', ur: 'کارٹن / بیگ' },
      { key: 'inner_unit', required: true, allowed: ['pack', 'sachet', 'bundle'], en: 'pack / sachet / bundle', ur: 'پیک / ساشے / بنڈل' },
      { key: 'inner_per_outer', required: true, type: 'int', en: 'Packs or sachets in one carton/bag', ur: 'ایک کارٹن/بیگ میں پیک یا ساشے' },
      { key: 'inner_weight_g', required: true, type: 'number', en: 'Weight of one pack/sachet in grams', ur: 'ایک پیک/ساشے کا وزن گرام میں' },
      { key: 'barcode', en: 'Barcode', ur: 'بار کوڈ' },
      { key: 'distributor_price', type: 'number', en: 'Price to distributor per carton/bag (Rs)', ur: 'ڈسٹری بیوٹر قیمت فی کارٹن/بیگ' },
      { key: 'shop_price_outer', type: 'number', en: 'Price to shop per carton/bag (Rs)', ur: 'دکان قیمت فی کارٹن/بیگ' },
      { key: 'shop_price_inner', type: 'number', en: 'Price to shop per pack/sachet (Rs)', ur: 'دکان قیمت فی پیک/ساشے' },
      { key: 'mrp_inner', type: 'number', en: 'MRP per pack/sachet (Rs)', ur: 'پرنٹ شدہ قیمت فی پیک/ساشے' },
    ],
  },
  users: {
    title: 'Users',
    needsCutoff: false,
    columns: [
      { key: 'username', required: true, en: 'Username (usually phone number)', ur: 'یوزر نیم (عموماً فون نمبر)' },
      { key: 'full_name', required: true, en: 'Full name', ur: 'پورا نام' },
      { key: 'full_name_urdu', en: 'Full name in Urdu', ur: 'پورا نام اردو میں' },
      { key: 'phone', en: 'Phone', ur: 'فون' },
      {
        key: 'role', required: true,
        allowed: ['admin', 'it_support', 'owner', 'accounts', 'dispatch', 'depot_keeper', 'zm', 'so', 'distributor', 'salesman'],
        en: 'Role code', ur: 'رول کوڈ',
      },
      { key: 'zone_code', en: 'Zone code (ZM, SO)', ur: 'زون کوڈ (ZM، SO)' },
      { key: 'depot_code', en: 'Depot code (depot keeper)', ur: 'ڈپو کوڈ (ڈپو کیپر)' },
      { key: 'distributor_code', en: 'Distributor code (distributor, salesman)', ur: 'ڈسٹری بیوٹر کوڈ (ڈسٹری بیوٹر، سیلز مین)' },
      { key: 'supervisor_username', en: 'ZM username (for SO)', ur: 'ZM یوزر نیم (SO کے لیے)' },
      { key: 'vehicle_no', en: 'Vehicle number (salesman)', ur: 'گاڑی نمبر (سیلز مین)' },
    ],
  },
};
