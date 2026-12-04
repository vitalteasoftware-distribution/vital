/// English / Urdu text for the apps. Use `S.of(lang).t('key')`.
/// Missing Urdu falls back to English; a missing key shows the key itself (easy to spot in testing).
class S {
  S._(this.lang);
  final String lang;

  static final _en = S._('en');
  static final _ur = S._('ur');
  static S of(String lang) => lang == 'ur' ? _ur : _en;

  bool get isUrdu => lang == 'ur';

  String t(String key, [Map<String, Object?> params = const {}]) {
    final entry = _strings[key];
    var text = entry == null ? key : (isUrdu ? entry.$2 : entry.$1);
    params.forEach((k, v) => text = text.replaceAll('{$k}', '${v ?? ''}'));
    return text;
  }

  static const Map<String, (String, String)> _strings = {
    // App
    'app.title': ('Vital Tea', 'وائٹل ٹی'),
    'app.office': ('Vital Tea Office', 'وائٹل ٹی آفس'),
    'lang.toggle': ('اردو', 'English'),

    // Common
    'common.save': ('Save', 'محفوظ کریں'),
    'common.cancel': ('Cancel', 'منسوخ'),
    'common.close': ('Close', 'بند کریں'),
    'common.add': ('Add', 'شامل کریں'),
    'common.edit': ('Edit', 'تبدیل کریں'),
    'common.search': ('Search', 'تلاش'),
    'common.refresh': ('Refresh', 'تازہ کریں'),
    'common.all': ('All', 'تمام'),
    'common.yes': ('Yes', 'ہاں'),
    'common.no': ('No', 'نہیں'),
    'common.none': ('None', 'کوئی نہیں'),
    'common.code': ('Code', 'کوڈ'),
    'common.name': ('Name', 'نام'),
    'common.nameEn': ('Name (English)', 'نام (انگریزی)'),
    'common.nameUr': ('Name (Urdu)', 'نام (اردو)'),
    'common.status': ('Status', 'اسٹیٹس'),
    'common.active': ('Active', 'فعال'),
    'common.inactive': ('Inactive', 'غیر فعال'),
    'common.phone': ('Phone', 'فون'),
    'common.address': ('Address', 'پتہ'),
    'common.date': ('Date', 'تاریخ'),
    'common.actions': ('Actions', 'کارروائیاں'),
    'common.required': ('Required', 'لازمی'),
    'common.invalidNumber': ('Enter a valid number', 'درست عدد لکھیں'),
    'common.saved': ('Saved', 'محفوظ ہو گیا'),
    'common.loading': ('Loading…', 'لوڈ ہو رہا ہے…'),
    'common.noData': ('Nothing to show', 'دکھانے کو کچھ نہیں'),
    'common.page': ('Page {page} of {pages} ({total} records)', 'صفحہ {page} از {pages} ({total} ریکارڈ)'),
    'common.copy': ('Copy', 'کاپی'),
    'common.copied': ('Copied', 'کاپی ہو گیا'),
    'common.confirm': ('Confirm', 'تصدیق کریں'),
    'common.balance': ('Balance', 'بیلنس'),
    'common.select': ('Select', 'منتخب کریں'),
    'common.from': ('From', 'سے'),
    'common.to': ('To', 'تک'),
    'common.details': ('Details', 'تفصیل'),

    // Login
    'login.title': ('Sign in', 'لاگ اِن'),
    'login.server': ('Server address', 'سرور ایڈریس'),
    'login.serverHint': ('e.g. https://api.vitaltea.pk', 'مثلاً https://api.vitaltea.pk'),
    'login.username': ('Username', 'یوزر نیم'),
    'login.password': ('Password', 'پاس ورڈ'),
    'login.submit': ('Sign in', 'لاگ اِن کریں'),
    'login.restoring': ('Signing you back in…', 'دوبارہ لاگ اِن ہو رہا ہے…'),
    'login.notOffice': (
      'This app is for office staff. Field users should use the Vital Tea Android app.',
      'یہ ایپ آفس اسٹاف کے لیے ہے۔ فیلڈ یوزر وائٹل ٹی اینڈرائیڈ ایپ استعمال کریں۔'
    ),
    'password.title': ('Set a new password', 'نیا پاس ورڈ بنائیں'),
    'password.intro': (
      'You are using a temporary password. Choose your own password to continue.',
      'آپ عارضی پاس ورڈ استعمال کر رہے ہیں۔ آگے بڑھنے کے لیے اپنا پاس ورڈ بنائیں۔'
    ),
    'password.current': ('Current password', 'موجودہ پاس ورڈ'),
    'password.new': ('New password', 'نیا پاس ورڈ'),
    'password.repeat': ('Repeat new password', 'نیا پاس ورڈ دوبارہ'),
    'password.rule': ('At least 8 characters, with a letter and a number', 'کم از کم 8 حروف، حرف اور ہندسہ دونوں'),
    'password.mismatch': ('Passwords do not match', 'پاس ورڈ ایک جیسے نہیں'),
    'password.change': ('Change password', 'پاس ورڈ تبدیل کریں'),
    'logout': ('Sign out', 'لاگ آؤٹ'),

    // Navigation
    'nav.home': ('Home', 'ہوم'),
    'nav.distributors': ('Distributors', 'ڈسٹری بیوٹرز'),
    'nav.shops': ('Shops', 'دکانیں'),
    'nav.zones': ('Zones & Depots', 'زون اور ڈپو'),
    'nav.users': ('Users', 'یوزرز'),
    'nav.products': ('Products & Prices', 'پروڈکٹس اور قیمتیں'),
    'nav.imports': ('Excel Import', 'ایکسل امپورٹ'),
    'nav.settings': ('Settings', 'سیٹنگز'),
    'nav.audit': ('Audit Log', 'آڈٹ لاگ'),

    // Home
    'home.welcome': ('Welcome, {name}', 'خوش آمدید، {name}'),
    'home.role': ('Role: {role}', 'رول: {role}'),
    'home.zones': ('Zones', 'زون'),
    'home.depots': ('Depots', 'ڈپو'),
    'home.distributors': ('Distributors', 'ڈسٹری بیوٹرز'),
    'home.users': ('Users', 'یوزرز'),
    'home.products': ('Products', 'پروڈکٹس'),
    'home.shops': ('Shops', 'دکانیں'),
    'home.outstanding': ('Distributor balance (total)', 'ڈسٹری بیوٹر بیلنس (کل)'),
    'home.phaseNote': (
      'Phase 1: master data, users, prices, opening balances and imports. Orders, stock and payments arrive in Phase 2.',
      'فیز 1: بنیادی ڈیٹا، یوزرز، قیمتیں، اوپننگ بیلنس اور امپورٹ۔ آرڈر، اسٹاک اور ادائیگیاں فیز 2 میں آئیں گی۔'
    ),

    // Zones & depots
    'zone.title': ('Zones', 'زون'),
    'zone.add': ('Add zone', 'زون شامل کریں'),
    'zone.edit': ('Edit zone', 'زون تبدیل کریں'),
    'depot.title': ('Depots and central warehouse', 'ڈپو اور مرکزی گودام'),
    'depot.add': ('Add depot', 'ڈپو شامل کریں'),
    'depot.edit': ('Edit depot', 'ڈپو تبدیل کریں'),
    'depot.central': ('Central warehouse', 'مرکزی گودام'),
    'depot.depot': ('Depot', 'ڈپو'),

    // Distributors
    'dist.add': ('Add distributor', 'ڈسٹری بیوٹر شامل کریں'),
    'dist.edit': ('Edit distributor', 'ڈسٹری بیوٹر تبدیل کریں'),
    'dist.businessName': ('Business name', 'کاروبار کا نام'),
    'dist.businessNameUr': ('Business name (Urdu)', 'کاروبار کا نام (اردو)'),
    'dist.owner': ('Owner name', 'مالک کا نام'),
    'dist.cnic': ('CNIC', 'شناختی کارڈ نمبر'),
    'dist.phone2': ('Second phone', 'دوسرا فون'),
    'dist.zone': ('Zone', 'زون'),
    'dist.so': ('Sales Officer', 'سیلز آفیسر'),
    'dist.depot': ('Supplying depot', 'سپلائی ڈپو'),
    'dist.terms': ('Payment terms', 'ادائیگی کی شرائط'),
    'dist.terms.advance': ('Advance', 'ایڈوانس'),
    'dist.terms.credit': ('Credit', 'ادھار'),
    'dist.creditMode': ('Credit limit check', 'کریڈٹ لمٹ چیک'),
    'credit.off': ('Off', 'بند'),
    'credit.warning': ('Warning only', 'صرف وارننگ'),
    'credit.block': ('Block', 'روک دیں'),
    'dist.creditLimit': ('Credit limit (Rs)', 'کریڈٹ لمٹ (روپے)'),
    'dist.creditDays': ('Credit days', 'ادھار کے دن'),
    'dist.invoiceTiming': ('Order booking invoice', 'آرڈر بکنگ انوائس'),
    'invoice.booking': ('At booking', 'بکنگ پر'),
    'invoice.delivery': ('At delivery', 'ڈیلیوری پر'),
    'dist.status.closed': ('Closed', 'بند'),
    'dist.ledger': ('Ledger', 'لیجر'),
    'dist.routes': ('Routes', 'روٹس'),
    'dist.opening': ('Post opening balance', 'اوپننگ بیلنس درج کریں'),
    'dist.openingAmount': ('Amount owed to company (Rs, minus for advance)', 'کمپنی کے ذمے رقم (روپے، ایڈوانس ہو تو منفی)'),
    'dist.openingAsOf': ('As of date', 'بتاریخ'),

    // Ledger
    'ledger.opening': ('Opening balance', 'اوپننگ بیلنس'),
    'ledger.closing': ('Closing balance', 'اختتامی بیلنس'),
    'ledger.debit': ('Debit', 'ڈیبٹ'),
    'ledger.credit': ('Credit', 'کریڈٹ'),
    'ledger.narration': ('Details', 'تفصیل'),
    'ledger.doc': ('Document', 'دستاویز'),

    // Routes
    'route.add': ('Add route', 'روٹ شامل کریں'),
    'route.edit': ('Edit route', 'روٹ تبدیل کریں'),
    'route.days': ('Visit days', 'دورے کے دن'),
    'route.salesman': ('Salesman', 'سیلز مین'),
    'route.shops': ('Shops', 'دکانیں'),
    'day.1': ('Mon', 'پیر'),
    'day.2': ('Tue', 'منگل'),
    'day.3': ('Wed', 'بدھ'),
    'day.4': ('Thu', 'جمعرات'),
    'day.5': ('Fri', 'جمعہ'),
    'day.6': ('Sat', 'ہفتہ'),
    'day.7': ('Sun', 'اتوار'),

    // Shops
    'shop.add': ('Add shop', 'دکان شامل کریں'),
    'shop.edit': ('Edit shop', 'دکان تبدیل کریں'),
    'shop.name': ('Shop name', 'دکان کا نام'),
    'shop.nameUr': ('Shop name (Urdu)', 'دکان کا نام (اردو)'),
    'shop.owner': ('Owner', 'مالک'),
    'shop.whatsapp': ('WhatsApp', 'واٹس ایپ'),
    'shop.route': ('Route', 'روٹ'),
    'shop.distributor': ('Distributor', 'ڈسٹری بیوٹر'),
    'shop.category': ('Category', 'قسم'),
    'cat.wholesale': ('Wholesale', 'ہول سیل'),
    'cat.retail': ('Retail', 'ریٹیل'),
    'cat.hotel': ('Hotel', 'ہوٹل'),
    'cat.other': ('Other', 'دیگر'),
    'shop.receipt': ('Receipt', 'رسید'),
    'receipt.paper': ('Paper', 'کاغذ'),
    'receipt.whatsapp': ('WhatsApp', 'واٹس ایپ'),
    'receipt.both': ('Both', 'دونوں'),
    'shop.creditLimit': ('Credit limit (Rs)', 'کریڈٹ لمٹ (روپے)'),
    'shop.status.pending': ('Pending approval', 'منظوری باقی'),
    'shop.order': ('Visit order', 'دورے کی ترتیب'),
    'shop.pickDistributor': ('Choose a distributor to see its shops', 'دکانیں دیکھنے کے لیے ڈسٹری بیوٹر منتخب کریں'),

    // Users
    'user.add': ('Add user', 'یوزر شامل کریں'),
    'user.edit': ('Edit user', 'یوزر تبدیل کریں'),
    'user.username': ('Username (usually phone number)', 'یوزر نیم (عموماً فون نمبر)'),
    'user.fullName': ('Full name', 'پورا نام'),
    'user.fullNameUr': ('Full name (Urdu)', 'پورا نام (اردو)'),
    'user.role': ('Role', 'رول'),
    'user.language': ('Language', 'زبان'),
    'user.zone': ('Zone', 'زون'),
    'user.depot': ('Depot', 'ڈپو'),
    'user.distributor': ('Distributor', 'ڈسٹری بیوٹر'),
    'user.supervisor': ('Zonal Manager', 'زونل مینیجر'),
    'user.vehicle': ('Vehicle number', 'گاڑی نمبر'),
    'user.discountCap': ('Max discount %', 'زیادہ سے زیادہ رعایت %'),
    'user.device': ('Phone / PC', 'فون / کمپیوٹر'),
    'user.lastLogin': ('Last login', 'آخری لاگ اِن'),
    'user.blocked': ('Blocked', 'بلاک'),
    'user.block': ('Block', 'بلاک کریں'),
    'user.unblock': ('Unblock', 'ان بلاک کریں'),
    'user.resetPassword': ('Reset password', 'پاس ورڈ ری سیٹ'),
    'user.resetDevice': ('Reset phone', 'فون ری سیٹ'),
    'user.resetDeviceConfirm': (
      'Unlink {name}\'s phone? They can then sign in on a new phone.',
      '{name} کا فون الگ کریں؟ پھر وہ نئے فون پر لاگ اِن کر سکیں گے۔'
    ),
    'user.blockConfirm': ('Block {name}? They will be signed out at once.', '{name} کو بلاک کریں؟ وہ فوراً لاگ آؤٹ ہو جائیں گے۔'),
    'user.tempPassword': ('Temporary password', 'عارضی پاس ورڈ'),
    'user.tempPasswordNote': (
      'Give this password to {name}. It works once; they must set their own password at first sign-in.',
      'یہ پاس ورڈ {name} کو دیں۔ پہلی بار لاگ اِن پر انہیں اپنا پاس ورڈ بنانا ہوگا۔'
    ),

    // Products
    'product.add': ('Add product', 'پروڈکٹ شامل کریں'),
    'product.edit': ('Edit product', 'پروڈکٹ تبدیل کریں'),
    'product.outer': ('Outer unit', 'بیرونی یونٹ'),
    'product.inner': ('Inner unit', 'اندرونی یونٹ'),
    'unit.carton': ('Carton', 'کارٹن'),
    'unit.bag': ('Bag', 'بیگ'),
    'unit.pack': ('Pack', 'پیک'),
    'unit.sachet': ('Sachet', 'ساشے'),
    'product.perOuter': ('Packs/sachets per carton/bag', 'فی کارٹن/بیگ پیک/ساشے'),
    'product.weight': ('Weight of one pack/sachet (g)', 'ایک پیک/ساشے کا وزن (گرام)'),
    'product.kgPerOuter': ('KG per carton/bag', 'کلو فی کارٹن/بیگ'),
    'product.barcode': ('Barcode', 'بار کوڈ'),
    'product.packing': ('Packing', 'پیکنگ'),
    'product.kgShort': ('KG / unit', 'کلو / یونٹ'),
    'price.distributorShort': ('Dist. price', 'ڈسٹری بیوٹر'),
    'price.shopOuterShort': ('Shop / ctn', 'دکان / کارٹن'),
    'price.shopInnerShort': ('Shop / pack', 'دکان / پیک'),
    'product.sort': ('Display order', 'ترتیب'),
    'price.distributor': ('Distributor price', 'ڈسٹری بیوٹر قیمت'),
    'price.shopOuter': ('Shop price / carton', 'دکان قیمت / کارٹن'),
    'price.shopInner': ('Shop price / pack', 'دکان قیمت / پیک'),
    'price.mrp': ('MRP / pack', 'پرنٹ قیمت / پیک'),
    'price.from': ('Effective from', 'نافذ از'),
    'price.set': ('New price', 'نئی قیمت'),
    'price.history': ('Price history', 'قیمتوں کی تاریخ'),
    'price.none': ('No price yet', 'ابھی قیمت نہیں'),
    'price.note': ('Note', 'نوٹ'),
    'price.neverEdited': (
      'Prices are never changed after saving. A new price starts from its date; older bills keep the old price.',
      'محفوظ قیمت کبھی تبدیل نہیں ہوتی۔ نئی قیمت اپنی تاریخ سے لاگو ہوتی ہے؛ پرانے بلوں پر پرانی قیمت رہتی ہے۔'
    ),

    // Imports
    'import.type': ('What to import', 'کیا امپورٹ کرنا ہے'),
    'import.shops': ('Shops and opening balances', 'دکانیں اور اوپننگ بیلنس'),
    'import.distributor_balances': ('Distributor opening balances', 'ڈسٹری بیوٹر اوپننگ بیلنس'),
    'import.products': ('Products and prices', 'پروڈکٹس اور قیمتیں'),
    'import.users': ('Users', 'یوزرز'),
    'import.step1': ('1. Download the Excel template and fill it in', '1۔ ایکسل ٹیمپلیٹ ڈاؤن لوڈ کر کے بھریں'),
    'import.step2': ('2. Choose the filled file and check it', '2۔ بھری ہوئی فائل منتخب کر کے چیک کریں'),
    'import.step3': ('3. Save to the system', '3۔ سسٹم میں محفوظ کریں'),
    'import.template': ('Download template', 'ٹیمپلیٹ ڈاؤن لوڈ'),
    'import.templateSaved': ('Template saved', 'ٹیمپلیٹ محفوظ ہو گیا'),
    'import.cutoff': ('Cut-off date for balances', 'بیلنس کی کٹ آف تاریخ'),
    'import.priceDate': ('Prices effective from (empty = today)', 'قیمتیں نافذ از (خالی = آج)'),
    'import.choose': ('Choose file and check', 'فائل منتخب کر کے چیک کریں'),
    'import.errors': ('{count} problems found. Fix them in Excel and choose the file again. Nothing was saved.',
        '{count} مسائل ملے۔ ایکسل میں درست کر کے فائل دوبارہ منتخب کریں۔ کچھ محفوظ نہیں ہوا۔'),
    'import.ready': ('{rows} rows checked, no problems. Ready to save.', '{rows} قطاریں چیک ہو گئیں، کوئی مسئلہ نہیں۔ محفوظ کرنے کے لیے تیار۔'),
    'import.commit': ('Save to system', 'سسٹم میں محفوظ کریں'),
    'import.done': ('Import saved', 'امپورٹ محفوظ ہو گئی'),
    'import.row': ('Row', 'قطار'),
    'import.column': ('Column', 'کالم'),
    'import.problem': ('Problem', 'مسئلہ'),
    'import.history': ('Previous imports', 'پچھلی امپورٹس'),
    'import.passwords': ('Temporary passwords (shown only once — print or copy now)', 'عارضی پاس ورڈ (صرف ایک بار دکھائے جائیں گے — ابھی پرنٹ یا کاپی کریں)'),
    'import.status.validated': ('Checked', 'چیک شدہ'),
    'import.status.has_errors': ('Has problems', 'مسائل ہیں'),
    'import.status.committed': ('Saved', 'محفوظ'),
    'import.file': ('File', 'فائل'),
    'import.rows': ('Rows', 'قطاریں'),

    // Settings
    'settings.value': ('Value', 'ویلیو'),
    'settings.default': ('(default)', '(ڈیفالٹ)'),
    'settings.editJson': ('Edit value (JSON)', 'ویلیو تبدیل کریں (JSON)'),
    'settings.badJson': ('Not valid JSON', 'درست JSON نہیں'),

    // Audit
    'audit.when': ('When', 'کب'),
    'audit.who': ('Who', 'کس نے'),
    'audit.action': ('Action', 'کارروائی'),
    'audit.record': ('Record', 'ریکارڈ'),
    'audit.change': ('Change', 'تبدیلی'),
  };
}
