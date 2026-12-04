import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../widgets/common.dart';
import '../widgets/form_dialog.dart';

/// Roles that use the office desktop app. Field roles use the Android app.
const kOfficeRoles = {'admin', 'it_support', 'owner', 'accounts', 'dispatch', 'depot_keeper'};

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _form = GlobalKey<FormState>();
  late final _server = TextEditingController(text: context.session.storage.serverUrl);
  late final _user = TextEditingController(text: context.session.storage.lastUsername);
  final _pass = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final e = context.session.lastError;
    if (e != null) _error = e.message;
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final session = context.session;
    setState(() {
      _busy = true;
      _error = null;
    });
    await session.storage.setServerUrl(_server.text);
    session.api.baseUrl = session.storage.serverUrl;
    try {
      await session.login(_user.text, _pass.text);
      if (!kOfficeRoles.contains(session.profile!.roleCode)) {
        final msg = session.sRead('login.notOffice');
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
      body: Center(
        child: SizedBox(
          width: 400,
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(28),
              child: Form(
                key: _form,
                child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Row(children: [
                    Icon(Icons.emoji_food_beverage, color: Theme.of(context).colorScheme.primary, size: 36),
                    const SizedBox(width: 12),
                    Expanded(child: Text(s.t('app.office'), style: Theme.of(context).textTheme.headlineSmall)),
                    TextButton(
                      onPressed: () => session.setLanguage(session.isUrdu ? 'en' : 'ur', persistOnServer: false),
                      child: Text(s.t('lang.toggle')),
                    ),
                  ]),
                  const SizedBox(height: 24),
                  textField(context, _server, s.t('login.server'), required: true, ltr: true, hint: s.t('login.serverHint')),
                  const SizedBox(height: 12),
                  textField(context, _user, s.t('login.username'), required: true, ltr: true),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _pass,
                    obscureText: true,
                    textDirection: TextDirection.ltr,
                    decoration: InputDecoration(labelText: s.t('login.password'), border: const OutlineInputBorder(), isDense: true),
                    validator: (v) => (v ?? '').isEmpty ? s.t('common.required') : null,
                    onFieldSubmitted: (_) => _submit(),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                  ],
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : Text(s.t('login.submit')),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

extension on SessionController {
  String sRead(String key) => S.of(language).t(key);
}

/// Used both at first login (forced) and from the user menu.
class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key, this.forced = false});
  final bool forced;
  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _cur = TextEditingController();
  final _new = TextEditingController();
  final _rep = TextEditingController();
  bool _busy = false;
  String? _error;

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await context.session.changePassword(_cur.text, _new.text);
      if (!widget.forced && mounted) {
        context.toast(context.tr('common.saved'));
        Navigator.pop(context);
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
    return Scaffold(
      appBar: widget.forced
          ? AppBar(title: Text(s.t('password.title')), actions: [
              TextButton(onPressed: () => context.session.logout(), child: Text(s.t('logout'))),
            ])
          : AppBar(title: Text(s.t('password.change'))),
      body: Center(
        child: SizedBox(
          width: 420,
          child: Form(
            key: _form,
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (widget.forced) Text(s.t('password.intro')),
              const SizedBox(height: 16),
              textField(context, _cur, s.t('password.current'), required: true, obscure: true, ltr: true),
              const SizedBox(height: 12),
              textField(context, _new, s.t('password.new'), required: true, obscure: true, ltr: true, hint: s.t('password.rule'),
                  validator: (v) => v.length < 8 || !RegExp(r'[A-Za-z]').hasMatch(v) || !RegExp(r'\d').hasMatch(v) ? s.t('password.rule') : null),
              const SizedBox(height: 12),
              textField(context, _rep, s.t('password.repeat'), required: true, obscure: true, ltr: true,
                  validator: (v) => v != _new.text ? s.t('password.mismatch') : null),
              if (_error != null) ...[const SizedBox(height: 12), Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))],
              const SizedBox(height: 20),
              FilledButton(onPressed: _busy ? null : _submit, child: Text(s.t('common.save'))),
            ]),
          ),
        ),
      ),
    );
  }
}
