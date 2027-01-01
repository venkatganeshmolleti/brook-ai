import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

void main() => runApp(const BrookMobileApp());

class BrookMobileApp extends StatelessWidget {
  const BrookMobileApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'BROOK AI',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: const Color(0xFF04040A),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFFA78BFA),
          secondary: Color(0xFF67E8F9),
          surface: Color(0xFF0E0E1C),
        ),
      ),
      home: const BrookHome(),
    );
  }
}

class BrookHome extends StatefulWidget {
  const BrookHome({super.key});

  @override
  State<BrookHome> createState() => _BrookHomeState();
}

class _BrookHomeState extends State<BrookHome> {
  final _hostCtrl = TextEditingController(text: 'http://100.64.0.1:8766');
  final _msgCtrl = TextEditingController();
  String _token = '';
  bool _connected = false;
  Map<String, dynamic>? _telemetry;
  final List<Map<String, String>> _chat = [];
  int _tab = 0;

  Future<void> _connect() async {
    try {
      final base = _hostCtrl.text.trim().replaceAll(RegExp(r'/+$'), '');
      final res = await http.get(Uri.parse('$base/api/session')).timeout(const Duration(seconds: 5));
      final data = jsonDecode(res.body);
      if (data['ok'] == true && data['token'] != null) {
        setState(() {
          _token = data['token'];
          _connected = true;
        });
        await _refreshTelemetry();
      }
    } catch (e) {
      _toast('Connection failed: $e');
    }
  }

  Future<void> _refreshTelemetry() async {
    if (!_connected) return;
    final base = _hostCtrl.text.trim().replaceAll(RegExp(r'/+$'), '');
    final res = await http.get(
      Uri.parse('$base/api/telemetry'),
      headers: {'X-Brook-Token': _token},
    );
    if (res.statusCode == 200) {
      setState(() => _telemetry = jsonDecode(res.body));
    }
  }

  Future<void> _pcAction(String action, [Map<String, dynamic>? params, bool confirm = false]) async {
    if (!_connected) {
      _toast('Connect to your laptop first!');
      return;
    }
    final base = _hostCtrl.text.trim().replaceAll(RegExp(r'/+$'), '');
    final res = await http.post(
      Uri.parse('$base/api/action'),
      headers: {'X-Brook-Token': _token, 'Content-Type': 'application/json'},
      body: jsonEncode({'action': action, 'params': params ?? {}, 'confirm': confirm}),
    );
    final data = jsonDecode(res.body);
    if (data['needs_confirm'] == true && mounted) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (_) => AlertDialog(
          title: const Text('Permission Required'),
          content: Text(data['prompt'] ?? 'Run $action?'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
            ElevatedButton(onPressed: () => Navigator.pop(context, true), child: const Text('Approve')),
          ],
        ),
      );
      if (ok == true) await _pcAction(action, params, true);
      return;
    }
    _toast(data['message'] ?? data['error'] ?? 'Done');
    await _refreshTelemetry();
  }

  Future<void> _sendChat() async {
    final text = _msgCtrl.text.trim();
    if (text.isEmpty || !_connected) return;
    _msgCtrl.clear();
    setState(() => _chat.add({'role': 'user', 'text': text}));
    final base = _hostCtrl.text.trim().replaceAll(RegExp(r'/+$'), '');
    try {
      final res = await http.post(
        Uri.parse('$base/api/sec/chat'),
        headers: {'X-Brook-Token': _token, 'Content-Type': 'application/json'},
        body: jsonEncode({'prompt': text, 'model': 'gemma3:4b', 'think': false}),
      );
      final data = jsonDecode(res.body);
      setState(() => _chat.add({'role': 'ai', 'text': data['content'] ?? data['error'] ?? 'No reply'}));
    } catch (e) {
      setState(() => _chat.add({'role': 'ai', 'text': 'Error: $e'}));
    }
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('BROOK — Soul King OS'),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _refreshTelemetry),
        ],
      ),
      body: _tab == 0 ? _buildControls() : _buildChat(),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.memory), label: 'PC Control'),
          NavigationDestination(icon: Icon(Icons.chat_bubble_outline), label: 'AI Chat'),
        ],
      ),
    );
  }

  Widget _buildControls() {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        TextField(
          controller: _hostCtrl,
          decoration: const InputDecoration(
            labelText: 'Laptop Brook URL (Tailscale IP:8766)',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        ElevatedButton.icon(
          onPressed: _connect,
          icon: Icon(_connected ? Icons.verified_user : Icons.link),
          label: Text(_connected ? 'Connected (Armor Active)' : 'Connect to Laptop'),
        ),
        const SizedBox(height: 16),
        if (_telemetry != null)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('CPU: ${_telemetry!['cpu_pct']}%  ·  RAM: ${_telemetry!['ram_pct']}%'),
                  Text('C: Free: ${_telemetry!['disk_free_gb']} GB  ·  Battery: ${_telemetry!['battery_pct'] ?? 'AC'}%'),
                ],
              ),
            ),
          ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            ElevatedButton(onPressed: () => _pcAction('turbo_diagnostics'), child: const Text('🚀 Turbo Scan')),
            ElevatedButton(onPressed: () => _pcAction('screenshot'), child: const Text('📸 Screenshot')),
            ElevatedButton(onPressed: () => _pcAction('volume', {'mode': 'up'}), child: const Text('🔊 Vol +')),
            ElevatedButton(onPressed: () => _pcAction('volume', {'mode': 'down'}), child: const Text('🔉 Vol -')),
            ElevatedButton(onPressed: () => _pcAction('media', {'mode': 'toggle'}), child: const Text('⏯ Play/Pause')),
            ElevatedButton(onPressed: () => _pcAction('lock_pc'), child: const Text('🔒 Lock PC')),
          ],
        ),
      ],
    );
  }

  Widget _buildChat() {
    return Column(
      children: [
        Expanded(
          child: ListView.builder(
            padding: const EdgeInsets.all(12),
            itemCount: _chat.length,
            itemBuilder: (_, i) {
              final m = _chat[i];
              final isUser = m['role'] == 'user';
              return Align(
                alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
                child: Container(
                  margin: const EdgeInsets.symmetric(vertical: 4),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: isUser ? const Color(0xFF4C1D95) : const Color(0xFF141428),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(m['text'] ?? ''),
                ),
              );
            },
          ),
        ),
        Padding(
          padding: const EdgeInsets.all(10),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _msgCtrl,
                  decoration: const InputDecoration(hintText: 'Ask gemma3:4b...', border: OutlineInputBorder()),
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filled(onPressed: _sendChat, icon: const Icon(Icons.send)),
            ],
          ),
        ),
      ],
    );
  }
}
