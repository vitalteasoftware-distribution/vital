import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

const _types = ['shops', 'distributor_balances', 'products', 'users'];
const _needsCutoff = {'shops', 'distributor_balances'};

class ImportsScreen extends StatefulWidget {
  const ImportsScreen({super.key});
  @override
  State<ImportsScreen> createState() => _ImportsScreenState();
}

class _ImportsScreenState extends State<ImportsScreen> {
  final _history = GlobalKey<PagedTableState>();
  String _type = 'shops';
  String? _cutoff;
  Map<String, dynamic>? _job;
  List<Map<String, dynamic>> _passwords = [];
  bool _busy = false;

  Future<void> _downloadTemplate() async {
    final s = context.sRead;
    final bytes = await context.guard(() => context.api.getBytes('/imports/templates/$_type'));
    if (bytes == null || !mounted) return;
    final name = 'vital-tea-$_type-template.xlsx';
    if (kIsWeb) {
      context.toast(s.t('import.templateSaved'));
      return;
    }
    final loc = await getSaveLocation(suggestedName: name, acceptedTypeGroups: const [XTypeGroup(label: 'Excel', extensions: ['xlsx'])]);
    if (loc == null) return;
    await XFile.fromData(bytes, name: name).saveTo(loc.path);
    if (mounted) context.toast(s.t('import.templateSaved'));
  }

  Future<void> _chooseAndCheck() async {
    final file = await openFile(acceptedTypeGroups: const [XTypeGroup(label: 'Excel', extensions: ['xlsx'])]);
    if (file == null || !mounted) return;
    setState(() {
      _busy = true;
      _job = null;
      _passwords = [];
    });
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    final job = await context.guard(() => context.api.upload('/imports/$_type', file.name, bytes, {'cutoffDate': ?_cutoff}));
    if (!mounted) return;
    setState(() {
      _busy = false;
      _job = job as Map<String, dynamic>?;
    });
    _history.currentState?.reload(page: 1);
  }

  Future<void> _commit() async {
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.post('/imports/${_job!['id']}/commit'), success: context.tr('import.done'));
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (r != null) {
        _job = r as Map<String, dynamic>;
        _passwords = ((r['temporaryPasswords'] as List?) ?? []).cast();
      }
    });
    _history.currentState?.reload(page: 1);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    context.watch<SessionController>();
    final job = _job;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      PageHeader(title: s.t('nav.imports')),
      Expanded(
        child: ListView(padding: const EdgeInsets.symmetric(horizontal: 24), children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                SizedBox(
                  width: 360,
                  child: dropdown<String>(s.t('import.type'), _type, {for (final t in _types) t: s.t('import.$t')}, (v) => setState(() {
                        _type = v!;
                        _job = null;
                        _passwords = [];
                      })),
                ),
                const SizedBox(height: 16),
                Text(s.t('import.step1'), style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: 8),
                OutlinedButton.icon(onPressed: _downloadTemplate, icon: const Icon(Icons.download), label: Text(s.t('import.template'))),
                const SizedBox(height: 16),
                Text(s.t('import.step2'), style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: 8),
                Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  SizedBox(
                    width: 260,
                    child: DateField(
                      label: s.t(_needsCutoff.contains(_type) ? 'import.cutoff' : 'import.priceDate'),
                      value: _cutoff,
                      required: _needsCutoff.contains(_type),
                      onChanged: (v) => setState(() => _cutoff = v),
                    ),
                  ),
                  FilledButton.icon(
                    onPressed: _busy || (_needsCutoff.contains(_type) && _cutoff == null) ? null : _chooseAndCheck,
                    icon: const Icon(Icons.upload_file),
                    label: Text(s.t('import.choose')),
                  ),
                  if (_busy) const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
                ]),
                if (job != null) ...[const SizedBox(height: 16), _result(s, job)],
              ]),
            ),
          ),
          const SizedBox(height: 16),
          Text(s.t('import.history'), style: Theme.of(context).textTheme.titleMedium),
          SizedBox(
            height: 360,
            child: PagedTable(
              key: _history,
              searchable: false,
              pageSize: 10,
              load: (p, ps, _) => context.api.get('/imports', {'page': p, 'pageSize': ps}),
              columns: [
                Col(s.t('common.date'), (r) => Ltr(Fmt.dateTime(r['createdAt']))),
                Col(s.t('import.type'), (r) => Text(s.t('import.${r['type']}'))),
                Col(s.t('import.file'), (r) => Ltr(r['fileName'])),
                Col(s.t('import.rows'), (r) => Ltr('${r['rowsTotal']}'), numeric: true),
                Col(s.t('common.status'), (r) => StatusChip(s.t('import.status.${r['status']}'),
                    color: switch (r['status']) { 'committed' => Colors.green, 'validated' => Colors.blue, _ => Colors.red })),
              ],
            ),
          ),
        ]),
      ),
    ]);
  }

  Widget _result(S s, Map<String, dynamic> job) {
    final errors = (job['errors'] as List).cast<Map>();
    if (job['status'] == 'has_errors') {
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(s.t('import.errors', {'count': job['errorCount']}), style: TextStyle(color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.w600)),
        const SizedBox(height: 8),
        ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 320),
          child: SingleChildScrollView(
            child: DataTable(columns: [
              DataColumn(label: Text(s.t('import.row')), numeric: true),
              DataColumn(label: Text(s.t('import.column'))),
              DataColumn(label: Text(s.t('import.problem'))),
            ], rows: [
              for (final e in errors)
                DataRow(cells: [DataCell(Ltr('${e['row']}')), DataCell(Ltr('${e['column']}')), DataCell(Ltr('${e['message']}'))]),
            ]),
          ),
        ),
      ]);
    }
    if (job['status'] == 'validated') {
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(s.t('import.ready', {'rows': job['rowsTotal']}), style: const TextStyle(color: Colors.green, fontWeight: FontWeight.w600)),
        const SizedBox(height: 8),
        Text(s.t('import.step3'), style: Theme.of(context).textTheme.titleSmall),
        const SizedBox(height: 8),
        FilledButton.icon(onPressed: _busy ? null : _commit, icon: const Icon(Icons.save), label: Text(s.t('import.commit'))),
      ]);
    }
    final result = (job['result'] as Map?) ?? {};
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(s.t('import.done'), style: const TextStyle(color: Colors.green, fontWeight: FontWeight.w600)),
      Ltr(result.entries.map((e) => '${e.key}: ${e.value}').join('   ')),
      if (_passwords.isNotEmpty) ...[
        const SizedBox(height: 12),
        Text(s.t('import.passwords'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
        TextButton.icon(
          icon: const Icon(Icons.copy),
          label: Text(s.t('common.copy')),
          onPressed: () {
            Clipboard.setData(ClipboardData(text: _passwords.map((p) => '${p['username']}\t${p['temporaryPassword']}').join('\n')));
            context.toast(s.t('common.copied'));
          },
        ),
        DataTable(columns: [
          DataColumn(label: Text(s.t('login.username'))),
          DataColumn(label: Text(s.t('user.tempPassword'))),
        ], rows: [
          for (final p in _passwords) DataRow(cells: [DataCell(Ltr(p['username'])), DataCell(SelectableText(p['temporaryPassword']))]),
        ]),
      ],
    ]);
  }
}
