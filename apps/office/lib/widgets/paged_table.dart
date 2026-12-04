import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:vital_core/vital_core.dart';

import 'common.dart';

class Col {
  const Col(this.label, this.cell, {this.numeric = false});
  final String label;
  final Widget Function(Map<String, dynamic> row) cell;
  final bool numeric;
}

/// A searchable, paged table. [load] gets (page, pageSize, search) and returns the API page
/// `{items, total, page, pageSize}` or a plain list.
class PagedTable extends StatefulWidget {
  const PagedTable({
    super.key,
    required this.columns,
    required this.load,
    this.filters = const [],
    this.onTap,
    this.searchable = true,
    this.pageSize = 50,
  });

  final List<Col> columns;
  final Future<dynamic> Function(int page, int pageSize, String q) load;
  final List<Widget> filters;
  final void Function(Map<String, dynamic> row)? onTap;
  final bool searchable;
  final int pageSize;

  @override
  State<PagedTable> createState() => PagedTableState();
}

class PagedTableState extends State<PagedTable> {
  final _search = TextEditingController();
  Timer? _debounce;
  List<Map<String, dynamic>> _rows = [];
  int _total = 0;
  int _page = 1;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    reload();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> reload({int? page}) async {
    _page = page ?? _page;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.load(_page, widget.pageSize, _search.text.trim());
      if (!mounted) return;
      setState(() {
        if (res is List) {
          _rows = res.cast<Map<String, dynamic>>();
          _total = _rows.length;
        } else {
          _rows = (res['items'] as List).cast<Map<String, dynamic>>();
          _total = res['total'] as int;
        }
        _loading = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final pages = (_total / widget.pageSize).ceil().clamp(1, 1 << 30);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (widget.searchable)
            SizedBox(
              width: 280,
              child: TextField(
                controller: _search,
                decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: s.t('common.search'), isDense: true, border: const OutlineInputBorder()),
                onChanged: (_) {
                  _debounce?.cancel();
                  _debounce = Timer(const Duration(milliseconds: 350), () => reload(page: 1));
                },
              ),
            ),
          ...widget.filters,
          IconButton(tooltip: s.t('common.refresh'), onPressed: () => reload(), icon: const Icon(Icons.refresh)),
        ]),
      ),
      const SizedBox(height: 8),
      Expanded(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? Center(child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)))
                : _rows.isEmpty
                    ? Center(child: Text(s.t('common.noData')))
                    : Scrollbar(
                        child: SingleChildScrollView(
                          padding: const EdgeInsets.symmetric(horizontal: 24),
                          child: SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            child: DataTable(
                              showCheckboxColumn: false,
                              headingTextStyle: const TextStyle(fontWeight: FontWeight.w600),
                              columns: [for (final c in widget.columns) DataColumn(label: Text(c.label), numeric: c.numeric)],
                              rows: [
                                for (final r in _rows)
                                  DataRow(
                                    onSelectChanged: widget.onTap == null ? null : (_) => widget.onTap!(r),
                                    cells: [for (final c in widget.columns) DataCell(c.cell(r))],
                                  ),
                              ],
                            ),
                          ),
                        ),
                      ),
      ),
      if (_total > widget.pageSize)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
          child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
            Text(s.t('common.page', {'page': _page, 'pages': pages, 'total': _total})),
            IconButton(onPressed: _page > 1 ? () => reload(page: _page - 1) : null, icon: const Icon(Icons.chevron_left)),
            IconButton(onPressed: _page < pages ? () => reload(page: _page + 1) : null, icon: const Icon(Icons.chevron_right)),
          ]),
        ),
    ]);
  }
}
