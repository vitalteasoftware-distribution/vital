import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import 'screens/home.dart';
import 'screens/login.dart';

const kApiUrl = String.fromEnvironment('API_URL', defaultValue: '');
const kAppVersion = '1.0.0';
const kGreen = Color(0xFF1F6B3A);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final storage = await AppStorage.open();
  if (storage.serverUrl.isEmpty && kApiUrl.isNotEmpty) await storage.setServerUrl(kApiUrl);
  // Field users default to Urdu.
  if (storage.lastUsername.isEmpty && storage.language == 'en') await storage.setLanguage('ur');
  final api = ApiClient(baseUrl: storage.serverUrl, platform: 'android', appVersion: kAppVersion);
  final session = SessionController(storage, api);
  runApp(ChangeNotifierProvider.value(value: session, child: const FieldApp()));
  session.restore();
}

class FieldApp extends StatelessWidget {
  const FieldApp({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionController>();
    final urdu = session.isUrdu;
    final base = ThemeData(useMaterial3: true, colorScheme: ColorScheme.fromSeed(seedColor: kGreen));
    final theme = urdu
        ? base.copyWith(
            textTheme: base.textTheme.apply(fontFamily: 'NotoNastaliqUrdu', fontSizeFactor: 0.95),
            primaryTextTheme: base.primaryTextTheme.apply(fontFamily: 'NotoNastaliqUrdu'),
          )
        : base;
    return MaterialApp(
      title: 'Vital Tea',
      debugShowCheckedModeBanner: false,
      theme: theme,
      locale: Locale(session.language),
      supportedLocales: const [Locale('en'), Locale('ur')],
      localizationsDelegates: const [GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
      home: session.restoring
          ? const Scaffold(body: Center(child: CircularProgressIndicator()))
          : !session.loggedIn
              ? const LoginScreen()
              : session.profile!.mustChangePassword
                  ? const ChangePasswordScreen()
                  : const HomeShell(),
    );
  }
}
