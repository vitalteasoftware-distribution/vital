import 'package:material_ui/material_ui.dart';
import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import 'config.dart';
import 'screens/login_screen.dart';
import 'screens/shell.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final storage = await AppStorage.open();
  if (storage.serverUrl.isEmpty && kDefaultApiUrl.isNotEmpty) await storage.setServerUrl(kDefaultApiUrl);
  final api = ApiClient(baseUrl: storage.serverUrl, platform: 'windows', appVersion: kAppVersion);
  final session = SessionController(storage, api);
  runApp(ChangeNotifierProvider.value(value: session, child: const VitalOfficeApp()));
  session.restore();
}

class VitalOfficeApp extends StatelessWidget {
  const VitalOfficeApp({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionController>();
    final s = S.of(session.language);
    return MaterialApp(
      title: s.t('app.office'),
      debugShowCheckedModeBanner: false,
      theme: buildTheme(session.isUrdu),
      locale: Locale(session.language),
      supportedLocales: const [Locale('en'), Locale('ur')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: session.restoring
          ? Scaffold(body: Center(child: Text(s.t('login.restoring'))))
          : !session.loggedIn
              ? const LoginScreen()
              : session.profile!.mustChangePassword
                  ? const ChangePasswordScreen(forced: true)
                  : const Shell(),
    );
  }
}
