import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';

const kFieldRoles = {'so', 'zm', 'distributor'};

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  late final _server = TextEditingController(text: context.session.storage.serverUrl);
  late final _user = TextEditingController(text: context.session.storage.lastUsername);
  final _pass = TextEditingController();
  bool _busy = false;
  bool _showServer = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final e = context.session.lastError;
    if (e != null) _error = e.message;
    _showServer = context.session.storage.serverUrl.isEmpty;
  }

  Future<void> _submit() async {
    final session = context.session;
    final s = S.of(session.language);
    setState(() {
      _busy = true;
      _error = null;
    });
    await session.storage.setServerUrl(_server.text);
    session.api.baseUrl = session.storage.serverUrl;
    try {
      await session.login(_user.text, _pass.text);
      final role = session.profile!.roleCode;
      if (!kFieldRoles.contains(role)) {
        final msg = s.t(role == 'salesman' ? 'field.salesmanRole' : 'field.officeRole');
        await session.logout();
        setState(() => _error = msg);
      }
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final session = context.watch<SessionController>();
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          Row(children: [
            Icon(Icons.emoji_food_beverage, size: 40, color: Theme.of(context).colorScheme.primary),
            const SizedBox(width: 12),
            Expanded(child: Text(s.t('field.title'), style: Theme.of(context).textTheme.headlineMedium)),
            TextButton(onPressed: () => session.setLanguage(session.isUrdu ? 'en' : 'ur', persistOnServer: false), child: Text(s.t('lang.toggle'))),
          ]),
          gap(32),
          if (_showServer) ...[
            TextField(controller: _server, textDirection: TextDirection.ltr, keyboardType: TextInputType.url, decoration: deco(s.t('login.server'), hint: s.t('login.serverHint'))),
            gap(),
          ],
          TextField(controller: _user, textDirection: TextDirection.ltr, keyboardType: TextInputType.phone, decoration: deco(s.t('login.username'))),
          gap(),
          TextField(controller: _pass, obscureText: true, textDirection: TextDirection.ltr, decoration: deco(s.t('login.password')), onSubmitted: (_) => _submit()),
          if (_error != null) ...[gap(), Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))],
          gap(24),
          SizedBox(
            height: 52,
            child: FilledButton(onPressed: _busy ? null : _submit, child: _busy ? const CircularProgressIndicator() : Text(s.t('login.submit'), style: const TextStyle(fontSize: 18))),
          ),
          gap(24),
          if (!_showServer) TextButton(onPressed: () => setState(() => _showServer = true), child: Text(s.t('login.server'))),
        ]),
      ),
    );
  }
}

class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key, this.voluntary = false});
  final bool voluntary;
  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _cur = TextEditingController();
  final _new = TextEditingController();
  final _rep = TextEditingController();
  String? _error;
  bool _busy = false;

  Future<void> _submit() async {
    final s = S.of(context.session.language);
    final p = _new.text;
    if (p.length < 8 || !RegExp(r'[A-Za-z]').hasMatch(p) || !RegExp(r'\d').hasMatch(p)) return setState(() => _error = s.t('password.rule'));
    if (p != _rep.text) return setState(() => _error = s.t('password.mismatch'));
    setState(() => _busy = true);
    try {
      await context.session.changePassword(_cur.text, p);
      if (widget.voluntary && mounted) Navigator.pop(context);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Scaffold(
      appBar: AppBar(title: Text(s.t(widget.voluntary ? 'password.change' : 'password.title')), actions: [
        if (!widget.voluntary) TextButton(onPressed: () => context.session.logout(), child: Text(s.t('logout'))),
      ]),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        if (!widget.voluntary) Text(s.t('password.intro')),
        gap(16),
        TextField(controller: _cur, obscureText: true, textDirection: TextDirection.ltr, decoration: deco(s.t('password.current'))),
        gap(),
        TextField(controller: _new, obscureText: true, textDirection: TextDirection.ltr, decoration: deco(s.t('password.new'), hint: s.t('password.rule'))),
        gap(),
        TextField(controller: _rep, obscureText: true, textDirection: TextDirection.ltr, decoration: deco(s.t('password.repeat'))),
        if (_error != null) ...[gap(), Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))],
        gap(24),
        SizedBox(height: 52, child: FilledButton(onPressed: _busy ? null : _submit, child: Text(s.t('common.save')))),
      ]),
    );
  }
}
