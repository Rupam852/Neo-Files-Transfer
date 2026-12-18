import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../config.dart';
import '../services/auth_service.dart';
import '../services/api_service.dart';
import '../services/update_service.dart';
import '../services/theme_service.dart';
import '../services/security_service.dart';
import '../services/notification_service.dart';
import 'update_screen.dart';
import 'notification_settings_screen.dart';
import 'about_screen.dart';
import '../widgets/logout_dialog.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({Key? key}) : super(key: key);

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _folderIdController = TextEditingController();
  final _webhookUrlController = TextEditingController();
  final _telegramTokenController = TextEditingController();
  final _telegramChatIdController = TextEditingController();
  final _client = Supabase.instance.client;
  bool _isSaving = false;
  bool _notifyOnDownload = false;
  bool _savingWebhook = false;
  String? _validationError;
  List<Map<String, dynamic>> _b2Nodes = [];
  bool _loadingB2 = false;
  List<Map<String, dynamic>> _activeDevices = [];
  bool _loadingDevices = false;

  @override
  void initState() {
    super.initState();
    final authService = Provider.of<AuthService>(context, listen: false);
    _folderIdController.text = authService.profile?.driveFolderId ?? '';
    _notifyOnDownload = authService.profile?.notifyOnDownload ?? false;
    _webhookUrlController.text = authService.profile?.downloadWebhookUrl ?? '';
    _telegramTokenController.text = authService.profile?.telegramBotToken ?? '';
    _telegramChatIdController.text = authService.profile?.telegramChatId ?? '';
    _loadB2Nodes();
    _loadActiveDevices();
  }

  Future<void> _loadActiveDevices() async {
    final userId = _client.auth.currentUser?.id;
    if (userId == null) return;
    if (mounted) setState(() => _loadingDevices = true);
    try {
      final data = await _client
          .from('user_sessions')
          .select('*')
          .eq('user_id', userId)
          .order('last_active_at', ascending: false);
      if (mounted) {
        setState(() => _activeDevices = List<Map<String, dynamic>>.from(data as List));
      }
    } catch (_) {
      // Ignore if migration 038 not yet applied
    } finally {
      if (mounted) setState(() => _loadingDevices = false);
    }
  }

  Future<void> _revokeDevice(Map<String, dynamic> device) async {
    final authService = Provider.of<AuthService>(context, listen: false);
    if (device['session_key'] == authService.currentSessionKey) {
      await authService.signOut();
      return;
    }
    try {
      await _client.from('user_sessions').delete().eq('id', device['id']);
      if (mounted) {
        setState(() => _activeDevices.removeWhere((d) => d['id'] == device['id']));
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Logged out ${device['device_name']}')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to log out device: $e')),
        );
      }
    }
  }

  Future<void> _saveWebhookSettings() async {
    final userId = _client.auth.currentUser?.id;
    if (userId == null) return;
    setState(() => _savingWebhook = true);
    try {
      await _client.from('user_profiles').update({
        'notify_on_download': _notifyOnDownload,
        'download_webhook_url': _webhookUrlController.text.trim().isEmpty ? null : _webhookUrlController.text.trim(),
        'telegram_bot_token': _telegramTokenController.text.trim().isEmpty ? null : _telegramTokenController.text.trim(),
        'telegram_chat_id': _telegramChatIdController.text.trim().isEmpty ? null : _telegramChatIdController.text.trim(),
      }).eq('id', userId);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Download alert settings saved!')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to save alert settings: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _savingWebhook = false);
    }
  }

  Future<void> _loadB2Nodes() async {
    final userId = _client.auth.currentUser?.id;
    if (userId == null) return;
    if (mounted) setState(() => _loadingB2 = true);
    try {
      final data = await _client
          .from('storage_nodes')
          .select('id, owner_user_id, label, endpoint, region, bucket_name, max_bytes, used_bytes, is_active, created_at')
          .eq('owner_user_id', userId)
          .order('created_at', ascending: true);
      if (mounted) {
        setState(() {
          _b2Nodes = List<Map<String, dynamic>>.from(data as List);
        });
      }
    } catch (_) {
      // Ignore load error if migration not yet applied
    } finally {
      if (mounted) setState(() => _loadingB2 = false);
    }
  }

  String _formatStorageBytes(double bytes) {
    if (bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    int i = 0;
    double value = bytes;
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024;
      i++;
    }
    return '${value >= 10 || i == 0 ? value.toStringAsFixed(value % 1 == 0 ? 0 : 1) : value.toStringAsFixed(1)} ${units[i]}';
  }

  Future<void> _deleteB2Node(Map<String, dynamic> node) async {
    if (_b2Nodes.length <= 1) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Minimum 1 connected bucket is required. Use Change & Migrate to switch.')),
        );
      }
      return;
    }
    final used = (node['used_bytes'] as num?)?.toInt() ?? 0;
    if (used > 0) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Bucket is not empty. Use Change & Migrate first.')),
        );
      }
      return;
    }
    try {
      final nodeId = node['id'] as String;
      final existing = await _client
          .from('shared_files')
          .select('id')
          .eq('storage_node_id', nodeId)
          .limit(1);
      if ((existing as List).isNotEmpty) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('This bucket still has files linked to it.')),
          );
        }
        return;
      }
      await _client.from('storage_nodes').delete().eq('id', nodeId);
      if (mounted) {
        setState(() => _b2Nodes.removeWhere((n) => n['id'] == nodeId));
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Empty Backblaze B2 bucket removed.')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to remove bucket: $e')),
        );
      }
    }
  }

  Widget _providerToggle(bool isLight, String provider, void Function(String) onSelect, {bool enabled = true}) {
    Widget chip(String id, String label) {
      final selected = provider == id;
      return Expanded(
        child: GestureDetector(
          onTap: enabled ? () => onSelect(id) : null,
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 8),
            decoration: BoxDecoration(
              color: selected ? const Color(0xFF6366F1) : Colors.transparent,
              borderRadius: BorderRadius.circular(8),
            ),
            alignment: Alignment.center,
            child: Text(
              label,
              style: TextStyle(
                color: selected ? Colors.white : (isLight ? const Color(0xFF475569) : Colors.grey[400]),
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ),
      );
    }

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: isLight ? const Color(0xFFF1F5F9) : const Color(0xFF0F172A),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: isLight ? const Color(0xFFE2E8F0) : const Color(0xFF1E2D4A)),
      ),
      child: Row(
        children: [
          chip('b2', 'Backblaze B2'),
          const SizedBox(width: 4),
          chip('r2', 'Cloudflare R2'),
        ],
      ),
    );
  }

  void _showB2HelpDialog(bool isLight) {
    String helpProvider = 'b2';
    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          backgroundColor: isLight ? Colors.white : const Color(0xFF141E36),
          title: Row(
            children: [
              const Icon(Icons.help_outline_rounded, color: Color(0xFF6366F1), size: 20),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Storage Setup (B2 / R2)',
                  style: TextStyle(
                    color: isLight ? const Color(0xFF0F172A) : Colors.white,
                    fontSize: 16,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ],
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _providerToggle(isLight, helpProvider, (val) => setDlgState(() => helpProvider = val)),
                if (helpProvider == 'b2') ...[
                  _b2StepTile(isLight, '1. Create Free B2 Account', 'Go to backblaze.com and sign up for B2 Cloud Storage (10 GB free, no card required).'),
                  const SizedBox(height: 10),
                  _b2StepTile(isLight, '2. Create a Private Bucket', 'Open Buckets → Create a Bucket, enter a unique Bucket Name, keep it Private, and copy the S3 Endpoint (e.g. https://s3.us-west-004.backblazeb2.com).'),
                  const SizedBox(height: 10),
                  _b2StepTile(isLight, '3. Create Application Key', 'Go to Application Keys → Add a New Application Key. Restrict it to your new bucket with Read & Write access, then copy keyID & applicationKey.'),
                  const SizedBox(height: 10),
                  _b2StepTile(isLight, '4. Connect Here', 'Select Backblaze B2, paste Bucket Name, S3 Endpoint, Key ID, and Application Key, then tap Test & Connect.'),
                ] else ...[
                  _b2StepTile(isLight, '1. Enable Cloudflare R2', 'Open dash.cloudflare.com → R2 Object Storage (10 GB/month free, 10M free downloads, \$0 egress; card verification required).'),
                  const SizedBox(height: 10),
                  _b2StepTile(isLight, '2. Create an R2 Bucket', 'Tap + Create bucket, enter a Bucket Name, and copy the S3 API Endpoint (e.g. https://<ACCOUNT_ID>.r2.cloudflarestorage.com).'),
                  const SizedBox(height: 10),
                  _b2StepTile(isLight, '3. Create R2 API Token', 'Go to R2 → Manage R2 API Tokens → Create API Token with Object Read & Write, then copy Access Key ID & Secret Access Key.'),
                  const SizedBox(height: 10),
                  _b2StepTile(isLight, '4. Connect or Migrate Here', 'Select Cloudflare R2, paste Bucket Name, S3 Endpoint, Access Key ID, and Secret Access Key (set Max Storage to 9 GB to stay in free tier).'),
                ],
              ],
            ),
          ),
          actions: [
            ElevatedButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Got it'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _b2StepTile(bool isLight, String title, String body) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: isLight ? const Color(0xFFF8FAFC) : const Color(0xFF0F172A),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: isLight ? const Color(0xFFE2E8F0) : const Color(0xFF1E2D4A)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: TextStyle(color: isLight ? const Color(0xFF0F172A) : Colors.white, fontSize: 12.5, fontWeight: FontWeight.bold)),
          const SizedBox(height: 4),
          Text(body, style: TextStyle(color: isLight ? const Color(0xFF475569) : Colors.grey[400], fontSize: 11.5, height: 1.4)),
        ],
      ),
    );
  }

  Future<void> _showChangeAndMigrateB2Dialog(bool isLight, Map<String, dynamic> sourceNode) async {
    final labelCtrl = TextEditingController();
    final endpointCtrl = TextEditingController();
    final bucketCtrl = TextEditingController();
    final keyIdCtrl = TextEditingController();
    final appKeyCtrl = TextEditingController();
    final maxGbCtrl = TextEditingController();
    bool migrating = false;
    String provider = 'b2';
    String statusText = '';
    String? errorMsg;

    await showDialog(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          backgroundColor: isLight ? Colors.white : const Color(0xFF141E36),
          title: Text(
            'Change & Migrate Bucket',
            style: TextStyle(color: isLight ? const Color(0xFF0F172A) : Colors.white, fontSize: 17, fontWeight: FontWeight.bold),
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Move all files from ${sourceNode['bucket_name']} to Backblaze B2 or Cloudflare R2 with zero link loss.',
                  style: TextStyle(color: isLight ? const Color(0xFF475569) : Colors.grey[400], fontSize: 12),
                ),
                const SizedBox(height: 10),
                _providerToggle(isLight, provider, (val) => setDlgState(() => provider = val), enabled: !migrating),
                if (errorMsg != null)
                  Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.red.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(errorMsg!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                  ),
                TextField(controller: labelCtrl, enabled: !migrating, decoration: InputDecoration(labelText: 'New Label', hintText: provider == 'r2' ? 'My Cloudflare R2' : 'My Backblaze B2')),
                const SizedBox(height: 8),
                TextField(controller: bucketCtrl, enabled: !migrating, decoration: const InputDecoration(labelText: 'New Bucket Name')),
                const SizedBox(height: 8),
                TextField(controller: endpointCtrl, enabled: !migrating, decoration: InputDecoration(labelText: 'S3 Endpoint', hintText: provider == 'r2' ? 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com' : 'https://s3.us-west-004.backblazeb2.com')),
                const SizedBox(height: 8),
                TextField(controller: keyIdCtrl, enabled: !migrating, decoration: InputDecoration(labelText: provider == 'r2' ? 'Access Key ID' : 'New Key ID')),
                const SizedBox(height: 8),
                TextField(controller: appKeyCtrl, enabled: !migrating, obscureText: true, decoration: InputDecoration(labelText: provider == 'r2' ? 'Secret Access Key' : 'New Application Key')),
                const SizedBox(height: 8),
                TextField(controller: maxGbCtrl, enabled: !migrating, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: 'Max Storage (GB)', hintText: provider == 'r2' ? '9' : '10')),
                if (migrating) ...[
                  const SizedBox(height: 12),
                  const LinearProgressIndicator(),
                  const SizedBox(height: 6),
                  Text(statusText, style: TextStyle(color: isLight ? const Color(0xFF0F172A) : Colors.white70, fontSize: 12)),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: migrating ? null : () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: migrating
                  ? null
                  : () async {
                      if (bucketCtrl.text.trim().isEmpty ||
                          endpointCtrl.text.trim().isEmpty ||
                          keyIdCtrl.text.trim().isEmpty ||
                          appKeyCtrl.text.trim().isEmpty) {
                        setDlgState(() => errorMsg = 'Please fill in all fields.');
                        return;
                      }
                      setDlgState(() {
                        migrating = true;
                        errorMsg = null;
                        statusText = 'Testing new Backblaze B2 credentials...';
                      });
                      try {
                        final token = _client.auth.currentSession?.accessToken;
                        final userId = _client.auth.currentUser?.id;
                        final dio = Dio();

                        final testRes = await dio.post(
                          '${AppConfig.proxyUrl}/storage-nodes/test',
                          data: {
                            'endpoint': endpointCtrl.text.trim(),
                            'bucket_name': bucketCtrl.text.trim(),
                            'key_id': keyIdCtrl.text.trim(),
                            'app_key': appKeyCtrl.text.trim(),
                          },
                          options: Options(headers: {'Authorization': 'Bearer $token'}),
                        );
                        final testData = testRes.data as Map<String, dynamic>;
                        if (testData['success'] != true) {
                          throw Exception(testData['error'] ?? 'Connection test failed');
                        }

                        final maxGb = int.tryParse(maxGbCtrl.text.trim()) ?? 10;
                        final newNode = await _client
                            .from('storage_nodes')
                            .insert({
                              'owner_user_id': userId,
                              'is_platform_pool': false,
                              'provider': 'b2',
                              'label': labelCtrl.text.trim().isEmpty ? 'Backblaze B2' : labelCtrl.text.trim(),
                              'endpoint': testData['endpoint'],
                              'region': testData['region'],
                              'bucket_name': bucketCtrl.text.trim(),
                              'key_id': keyIdCtrl.text.trim(),
                              'app_key': testData['encrypted_app_key'] ?? appKeyCtrl.text.trim(),
                              'max_bytes': maxGb * 1024 * 1024 * 1024,
                            })
                            .select()
                            .single();

                        int migrated = 0;
                        while (true) {
                          final stepRes = await dio.post(
                            '${AppConfig.proxyUrl}/b2/migrate-bucket/step',
                            data: {
                              'source_node_id': sourceNode['id'],
                              'target_node_id': newNode['id'],
                            },
                            options: Options(headers: {'Authorization': 'Bearer $token'}),
                          );
                          final stepData = stepRes.data as Map<String, dynamic>;
                          final f = stepData['migrated_file'] as Map<String, dynamic>?;
                          if (f != null) {
                            migrated += 1;
                            setDlgState(() {
                              statusText = 'Migrated $migrated: ${f['file_name']} (${stepData['remaining_files']} left)';
                            });
                          }
                          if (stepData['done'] == true) break;
                        }

                        await _client.from('storage_nodes').delete().eq('id', sourceNode['id']);
                        if (ctx.mounted) Navigator.pop(ctx);
                        await _loadB2Nodes();
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('All $migrated files migrated to ${bucketCtrl.text.trim()}!')),
                          );
                        }
                      } catch (e) {
                        setDlgState(() {
                          migrating = false;
                          errorMsg = e.toString().replaceFirst('Exception: ', '');
                        });
                      }
                    },
              child: Text(migrating ? 'Migrating...' : 'Verify & Migrate'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _showAddB2Dialog(bool isLight) async {
    final labelCtrl = TextEditingController();
    final endpointCtrl = TextEditingController();
    final bucketCtrl = TextEditingController();
    final keyIdCtrl = TextEditingController();
    final appKeyCtrl = TextEditingController();
    final maxGbCtrl = TextEditingController();
    bool testing = false;
    String provider = 'b2';
    String? errorMsg;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          backgroundColor: isLight ? Colors.white : const Color(0xFF141E36),
          title: Text(
            'Connect Storage Bucket',
            style: TextStyle(color: isLight ? const Color(0xFF0F172A) : Colors.white, fontSize: 17, fontWeight: FontWeight.bold),
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                _providerToggle(isLight, provider, (val) => setDlgState(() => provider = val), enabled: !testing),
                if (errorMsg != null)
                  Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.red.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: Colors.red.withOpacity(0.3)),
                    ),
                    child: Text(errorMsg!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                  ),
                TextField(controller: labelCtrl, decoration: InputDecoration(labelText: 'Label', hintText: provider == 'r2' ? 'My Cloudflare R2' : 'My Backblaze B2')),
                const SizedBox(height: 8),
                TextField(controller: bucketCtrl, decoration: const InputDecoration(labelText: 'Bucket Name')),
                const SizedBox(height: 8),
                TextField(controller: endpointCtrl, decoration: InputDecoration(labelText: 'S3 Endpoint', hintText: provider == 'r2' ? 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com' : 'https://s3.us-west-004.backblazeb2.com')),
                const SizedBox(height: 8),
                TextField(controller: keyIdCtrl, decoration: InputDecoration(labelText: provider == 'r2' ? 'Access Key ID' : 'Key ID (keyID)')),
                const SizedBox(height: 8),
                TextField(controller: appKeyCtrl, obscureText: true, decoration: InputDecoration(labelText: provider == 'r2' ? 'Secret Access Key' : 'Application Key')),
                const SizedBox(height: 8),
                TextField(controller: maxGbCtrl, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: 'Max Storage (GB)', hintText: provider == 'r2' ? '9' : '10')),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: testing ? null : () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: testing
                  ? null
                  : () async {
                      if (bucketCtrl.text.trim().isEmpty ||
                          endpointCtrl.text.trim().isEmpty ||
                          keyIdCtrl.text.trim().isEmpty ||
                          appKeyCtrl.text.trim().isEmpty) {
                        setDlgState(() => errorMsg = 'Please fill in all fields.');
                        return;
                      }
                      setDlgState(() {
                        testing = true;
                        errorMsg = null;
                      });
                      try {
                        final token = _client.auth.currentSession?.accessToken;
                        final userId = _client.auth.currentUser?.id;
                        final res = await Dio().post(
                          '${AppConfig.proxyUrl}/storage-nodes/test',
                          data: {
                            'endpoint': endpointCtrl.text.trim(),
                            'bucket_name': bucketCtrl.text.trim(),
                            'key_id': keyIdCtrl.text.trim(),
                            'app_key': appKeyCtrl.text.trim(),
                          },
                          options: Options(headers: {'Authorization': 'Bearer $token'}),
                        );
                        final data = res.data as Map<String, dynamic>;
                        if (data['success'] != true) {
                          throw Exception(data['error'] ?? 'Connection test failed');
                        }
                        final maxGb = int.tryParse(maxGbCtrl.text.trim()) ?? 10;
                        await _client.from('storage_nodes').insert({
                          'owner_user_id': userId,
                          'is_platform_pool': false,
                          'provider': 'b2',
                          'label': labelCtrl.text.trim().isEmpty ? 'Backblaze B2' : labelCtrl.text.trim(),
                          'endpoint': data['endpoint'],
                          'region': data['region'],
                          'bucket_name': bucketCtrl.text.trim(),
                          'key_id': keyIdCtrl.text.trim(),
                          'app_key': data['encrypted_app_key'] ?? appKeyCtrl.text.trim(),
                          'max_bytes': maxGb * 1024 * 1024 * 1024,
                        });
                        if (ctx.mounted) Navigator.pop(ctx);
                        await _loadB2Nodes();
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Backblaze B2 bucket connected!')),
                          );
                        }
                      } catch (e) {
                        setDlgState(() {
                          testing = false;
                          errorMsg = e.toString().replaceFirst('Exception: ', '');
                        });
                      }
                    },
              child: Text(testing ? 'Testing...' : 'Test & Connect'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  void dispose() {
    _folderIdController.dispose();
    super.dispose();
  }

  Future<void> _handleAutoCreateFolder() async {
    final authService = Provider.of<AuthService>(context, listen: false);
    final userId = authService.currentUser?.id;
    if (userId == null) return;
    final isLight = Theme.of(context).brightness == Brightness.light;

    if (authService.profile?.driveFolderId != null && authService.profile!.driveFolderId!.isNotEmpty) {
      showDialog(
        context: context,
        builder: (ctx) => AlertDialog(
          backgroundColor: isLight ? Colors.white : const Color(0xFF0F172A),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          contentPadding: const EdgeInsets.all(24),
          title: Row(
            children: [
              const Icon(LucideIcons.sparkles, color: Colors.indigoAccent, size: 20),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Create New Folder?',
                  style: TextStyle(
                    color: isLight ? const Color(0xFF0F172A) : Colors.white,
                    fontWeight: FontWeight.bold,
                    fontSize: 16,
                  ),
                ),
              ),
            ],
          ),
          content: Text(
            'A fresh Neo Files Transfer folder will be created in your Google Drive and set as your primary upload destination.\n\n'
            '📌 Important Note:\n'
            '• Your existing files will remain in your previous folder and their download links will stay 100% active.\n'
            '• If you want all files in one place, you can manually move/shift them into the new folder in Google Drive.',
            style: TextStyle(
              color: isLight ? const Color(0xFF475569) : Colors.white70,
              fontSize: 12.5,
              height: 1.45,
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text('Cancel', style: TextStyle(color: isLight ? const Color(0xFF64748B) : Colors.white60)),
            ),
            ElevatedButton(
              onPressed: () {
                Navigator.pop(ctx);
                _executeDirectFolderCreate();
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: Colors.indigo.shade600,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
              child: const Text('Confirm & Create', style: TextStyle(fontWeight: FontWeight.bold)),
            ),
          ],
        ),
      );
    } else {
      await _executeDirectFolderCreate();
    }
  }

  Future<void> _executeDirectFolderCreate() async {
    setState(() {
      _isSaving = true;
      _validationError = null;
    });

    try {
      final apiService = Provider.of<ApiService>(context, listen: false);
      final authService = Provider.of<AuthService>(context, listen: false);
      final userId = authService.currentUser?.id;
      if (userId == null) return;

      final folderId = await apiService.createDriveFolder('Neo Files Transfer', 'root');

      await _client.from('user_profiles').update({
        'is_folder_verified': true,
      }).eq('id', userId);

      await authService.loadProfile(authService.currentUser!);

      setState(() {
        _folderIdController.text = folderId;
      });

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Neo Files Transfer folder created & connected successfully!'),
            backgroundColor: Colors.green,
          ),
        );
      }
    } catch (e) {
      String msg = e.toString();
      if (msg.startsWith('Exception: ')) {
        msg = msg.substring('Exception: '.length);
      }
      setState(() {
        _validationError = msg;
      });
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  void _showSignOutDialog(AuthService authService) {
    LogoutDialog.show(context, authService);
  }

  @override
  Widget build(BuildContext context) {
    final authService = Provider.of<AuthService>(context);
    final profile = authService.profile;
    final updateService = Provider.of<UpdateService>(context);
    final isLight = Theme.of(context).brightness == Brightness.light;

    final bgColor = isLight ? const Color(0xFFF8FAFC) : const Color(0xFF030712);
    final cardBg = isLight ? Colors.white : const Color(0xFF0F172A).withOpacity(0.5);
    final cardBorder = isLight ? const Color(0xFFE2E8F0) : Colors.white.withOpacity(0.04);
    final titleTextColor = isLight ? const Color(0xFF0F172A) : Colors.white;
    final subtitleTextColor = isLight ? const Color(0xFF64748B) : Colors.grey.shade400;
    final sectionHeaderColor = isLight ? const Color(0xFF475569) : Colors.white70;
    final cardShadow = isLight
        ? [
            BoxShadow(
              color: Colors.black.withOpacity(0.04),
              blurRadius: 10,
              offset: const Offset(0, 2),
            ),
          ]
        : null;

    return GestureDetector(
      onTap: () => FocusScope.of(context).unfocus(),
      behavior: HitTestBehavior.opaque,
      child: Scaffold(
        backgroundColor: bgColor,
        appBar: AppBar(
          backgroundColor: isLight ? Colors.white : Colors.transparent,
          elevation: 0,
          scrolledUnderElevation: 0,
          leading: IconButton(
            icon: Icon(LucideIcons.arrowLeft, color: titleTextColor),
            onPressed: () => Navigator.pop(context),
          ),
          title: Text(
            'Settings',
            style: TextStyle(color: titleTextColor, fontWeight: FontWeight.bold),
          ),
        ),
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(24.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // User Card
              Container(
                padding: const EdgeInsets.all(16.0),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16.0),
                  border: Border.all(color: cardBorder),
                  boxShadow: cardShadow,
                ),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 28,
                      backgroundImage: profile?.avatarUrl != null && profile!.avatarUrl!.isNotEmpty
                          ? NetworkImage(profile.avatarUrl!)
                          : null,
                      backgroundColor: Colors.indigo.shade500,
                      child: profile?.avatarUrl == null || profile!.avatarUrl!.isEmpty
                          ? const Icon(LucideIcons.user, color: Colors.white)
                          : null,
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            profile?.name ?? 'Developer',
                            style: TextStyle(
                              color: titleTextColor,
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            profile?.email ?? authService.currentUser?.email ?? '',
                            style: TextStyle(
                              color: subtitleTextColor,
                              fontSize: 12.5,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 24),

              // App Appearance / Theme section
              Text(
                'APP APPEARANCE / THEME',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Consumer<ThemeService>(
                builder: (context, themeService, _) {
                  return Container(
                    padding: const EdgeInsets.all(16.0),
                    decoration: BoxDecoration(
                      color: isLight ? Colors.white : const Color(0xFF0F172A).withOpacity(0.6),
                      borderRadius: BorderRadius.circular(16.0),
                      border: Border.all(
                        color: isLight ? const Color(0xFFE2E8F0) : Colors.white.withOpacity(0.06),
                      ),
                      boxShadow: cardShadow,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              themeService.themeMode == ThemeMode.light
                                  ? LucideIcons.sun
                                  : themeService.themeMode == ThemeMode.dark
                                      ? LucideIcons.moon
                                      : LucideIcons.smartphone,
                              color: Colors.indigoAccent,
                              size: 20,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Choose Theme',
                                    style: TextStyle(
                                      color: titleTextColor,
                                      fontSize: 14.5,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    themeService.themeMode == ThemeMode.light
                                        ? 'Soft White Theme Active'
                                        : themeService.themeMode == ThemeMode.dark
                                            ? 'Midnight Dark Theme Active'
                                            : 'System Theme Active',
                                    style: TextStyle(
                                      color: subtitleTextColor,
                                      fontSize: 11.5,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 16),
                        // 3-Option Segmented Selector
                        Container(
                          padding: const EdgeInsets.all(4),
                          decoration: BoxDecoration(
                            color: isLight ? const Color(0xFFF1F5F9) : const Color(0xFF070B14),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: isLight ? const Color(0xFFE2E8F0) : const Color(0xFF1E293B),
                            ),
                          ),
                          child: Row(
                            children: [
                              // Dark Mode Button
                              Expanded(
                                child: _ThemeOptionButton(
                                  label: 'Dark',
                                  icon: LucideIcons.moon,
                                  isSelected: themeService.themeMode == ThemeMode.dark,
                                  isLightApp: isLight,
                                  onTap: () => themeService.setThemeMode(ThemeMode.dark),
                                ),
                              ),
                              const SizedBox(width: 4),
                              // Light Mode Button
                              Expanded(
                                child: _ThemeOptionButton(
                                  label: 'Light',
                                  icon: LucideIcons.sun,
                                  isSelected: themeService.themeMode == ThemeMode.light,
                                  isLightApp: isLight,
                                  onTap: () => themeService.setThemeMode(ThemeMode.light),
                                ),
                              ),
                              const SizedBox(width: 4),
                              // System Mode Button
                              Expanded(
                                child: _ThemeOptionButton(
                                  label: 'System',
                                  icon: LucideIcons.smartphone,
                                  isSelected: themeService.themeMode == ThemeMode.system,
                                  isLightApp: isLight,
                                  onTap: () => themeService.setThemeMode(ThemeMode.system),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
              const SizedBox(height: 28),

              // Cloud Storage (Backblaze B2 / Cloudflare R2) Section
              Text(
                'CLOUD STORAGE (B2 / R2)',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(18.0),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16.0),
                  border: Border.all(color: cardBorder),
                  boxShadow: cardShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'S3 Storage (Backblaze B2 / Cloudflare R2)',
                                style: TextStyle(color: isLight ? const Color(0xFF0F172A) : Colors.white, fontSize: 15, fontWeight: FontWeight.bold),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                'Connect Backblaze B2 (10 GB free, no card) or Cloudflare R2 (10 GB free, unlimited egress) & migrate anytime.',
                                style: TextStyle(color: subtitleTextColor, fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          onPressed: () => _showB2HelpDialog(isLight),
                          icon: const Icon(Icons.help_outline_rounded, color: Color(0xFF94A3B8), size: 20),
                          tooltip: 'How to setup Backblaze B2',
                        ),
                        IconButton(
                          onPressed: () => _showAddB2Dialog(isLight),
                          icon: const Icon(Icons.add_circle_outline_rounded, color: Color(0xFF6366F1)),
                          tooltip: 'Add B2 Bucket',
                        ),
                      ],
                    ),
                    if (_loadingB2)
                      const Padding(
                        padding: EdgeInsets.only(top: 12),
                        child: LinearProgressIndicator(),
                      )
                    else if (_b2Nodes.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      ..._b2Nodes.map((node) {
                        final used = (node['used_bytes'] as num?)?.toDouble() ?? 0;
                        final max = (node['max_bytes'] as num?)?.toDouble() ?? 1;
                        final pct = (used / max).clamp(0.0, 1.0);
                        final pctLabel = (pct * 100) < 1 && used > 0
                            ? '${(pct * 100).toStringAsFixed(1)}%'
                            : '${(pct * 100).toStringAsFixed(0)}%';
                        return Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: isLight ? const Color(0xFFF8FAFC) : const Color(0xFF0F172A),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: cardBorder),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      '${node['label']} (${node['bucket_name']})',
                                      style: TextStyle(color: isLight ? const Color(0xFF0F172A) : Colors.white, fontSize: 13, fontWeight: FontWeight.w600),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  IconButton(
                                    icon: const Icon(Icons.swap_horiz_rounded, size: 19, color: Color(0xFF6366F1)),
                                    onPressed: () => _showChangeAndMigrateB2Dialog(isLight, node),
                                    tooltip: 'Change & Migrate Bucket',
                                    padding: EdgeInsets.zero,
                                    constraints: const BoxConstraints(),
                                  ),
                                  if (_b2Nodes.length > 1 && used == 0) ...[
                                    const SizedBox(width: 8),
                                    IconButton(
                                      icon: const Icon(Icons.delete_outline, size: 18, color: Colors.redAccent),
                                      onPressed: () => _deleteB2Node(node),
                                      padding: EdgeInsets.zero,
                                      constraints: const BoxConstraints(),
                                    ),
                                  ],
                                ],
                              ),
                              const SizedBox(height: 8),
                              LinearProgressIndicator(value: pct, minHeight: 5, borderRadius: BorderRadius.circular(4)),
                              const SizedBox(height: 6),
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(
                                    '${_formatStorageBytes(used)} of ${_formatStorageBytes(max)} used',
                                    style: TextStyle(color: subtitleTextColor, fontSize: 11.5, fontWeight: FontWeight.w500),
                                  ),
                                  Text(
                                    pctLabel,
                                    style: const TextStyle(color: Color(0xFF6366F1), fontSize: 11.5, fontWeight: FontWeight.w700),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        );
                      }),
                    ],
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: () => _showAddB2Dialog(isLight),
                        icon: const Icon(Icons.cloud_upload_outlined, size: 16),
                        label: const Text('Connect Storage Bucket (B2 / R2)'),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 28),

              // Drive configuration section (disabled after B2 migration)
              if (false) ...[
              Text(
                'GOOGLE DRIVE INTEGRATION',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(18.0),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16.0),
                  border: Border.all(color: cardBorder),
                  boxShadow: cardShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Folder configuration input
                    Row(
                      children: [
                        Icon(
                          LucideIcons.folder,
                          color: profile?.isFolderVerified == true ? Colors.amber : Colors.grey,
                          size: 20,
                        ),
                        const SizedBox(width: 12),
                        Text(
                          'Drive Target Folder ID',
                          style: TextStyle(
                            color: titleTextColor,
                            fontSize: 14.5,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const Spacer(),
                        // Verified badge
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(
                            color: (profile?.isFolderVerified == true ? Colors.green : Colors.red)
                                .withOpacity(0.1),
                            borderRadius: BorderRadius.circular(6.0),
                          ),
                          child: Text(
                            profile?.isFolderVerified == true ? 'Verified' : 'Unverified',
                            style: TextStyle(
                              color: profile?.isFolderVerified == true ? Colors.green.shade400 : Colors.red.shade400,
                              fontSize: 10,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    ElevatedButton.icon(
                      onPressed: _isSaving ? null : _handleAutoCreateFolder,
                      icon: const Icon(LucideIcons.sparkles, size: 16),
                      label: Text(
                        authService.profile?.driveFolderId != null && authService.profile!.driveFolderId!.isNotEmpty
                            ? '✨ Re-create & Connect Drive Folder'
                            : '✨ Auto-Create & Connect Drive Folder',
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.indigo.shade600,
                        foregroundColor: Colors.white,
                        minimumSize: const Size(double.infinity, 48),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                        elevation: 4,
                      ),
                    ),
                    if (authService.profile?.driveFolderId != null && authService.profile!.driveFolderId!.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.indigo.withOpacity(isLight ? 0.06 : 0.08),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: Colors.indigo.withOpacity(isLight ? 0.18 : 0.2)),
                        ),
                        child: Text(
                          'Note: Existing files will remain in your previous folder and keep working. You can optionally move them manually in Google Drive if you wish.',
                          style: TextStyle(
                            color: isLight ? Colors.indigo.shade800 : Colors.indigoAccent,
                            fontSize: 11,
                            height: 1.35,
                          ),
                        ),
                      ),
                    ],
                    if (_validationError != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.redAccent.withOpacity(0.1),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: Colors.redAccent.withOpacity(0.2)),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Icon(LucideIcons.alertTriangle, color: Colors.redAccent, size: 16),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                _validationError!,
                                style: TextStyle(
                                  color: isLight ? Colors.red.shade900 : Colors.white70,
                                  fontSize: 12,
                                  height: 1.4,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 28),
              ],

              // App Security / Biometric Lock section
              Text(
                'APP SECURITY & PRIVACY',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Consumer<SecurityService>(
                builder: (context, securityService, _) {
                  return Container(
                    padding: const EdgeInsets.all(18.0),
                    decoration: BoxDecoration(
                      color: cardBg,
                      borderRadius: BorderRadius.circular(16.0),
                      border: Border.all(color: cardBorder),
                      boxShadow: cardShadow,
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 38,
                          height: 38,
                          decoration: BoxDecoration(
                            color: const Color(0xFF6366F1).withOpacity(0.12),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Icon(LucideIcons.shieldCheck, color: Color(0xFF6366F1), size: 20),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Biometric & PIN Lock',
                                style: TextStyle(
                                  color: titleTextColor,
                                  fontSize: 14.5,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                'Require Fingerprint, Face ID, or PIN to open app',
                                style: TextStyle(
                                  color: subtitleTextColor,
                                  fontSize: 11.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Switch(
                          value: securityService.isAppLockEnabled,
                          activeColor: const Color(0xFF6366F1),
                          onChanged: (val) async {
                            final ok = await securityService.setAppLockEnabled(val);
                            if (!ok && mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('Authentication cancelled. Lock unchanged.'),
                                  backgroundColor: Colors.amber,
                                ),
                              );
                            }
                          },
                        ),
                      ],
                    ),
                  );
                },
              ),
              const SizedBox(height: 28),

              // Notification Settings section
              Text(
                'NOTIFICATIONS',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Consumer<NotificationService>(
                builder: (context, notifService, _) {
                  final isMuted = !notifService.allNotificationsEnabled;
                  return InkWell(
                    onTap: () => Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => const NotificationSettingsScreen()),
                    ),
                    borderRadius: BorderRadius.circular(16.0),
                    child: Container(
                      padding: const EdgeInsets.all(18.0),
                      decoration: BoxDecoration(
                        color: cardBg,
                        borderRadius: BorderRadius.circular(16.0),
                        border: Border.all(color: cardBorder),
                        boxShadow: cardShadow,
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 38,
                            height: 38,
                            decoration: BoxDecoration(
                              color: isMuted
                                  ? (isLight ? const Color(0xFFF1F5F9) : Colors.white10)
                                  : const Color(0xFF6366F1).withOpacity(0.12),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Icon(
                              isMuted ? LucideIcons.bellOff : LucideIcons.bellRing,
                              color: isMuted
                                  ? (isLight ? const Color(0xFF94A3B8) : Colors.white38)
                                  : const Color(0xFF6366F1),
                              size: 20,
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Text(
                                      'Notification Settings',
                                      style: TextStyle(
                                        color: titleTextColor,
                                        fontSize: 14.5,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    if (isMuted) ...[
                                      const SizedBox(width: 8),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                                        decoration: BoxDecoration(
                                          color: Colors.amber.withOpacity(0.15),
                                          borderRadius: BorderRadius.circular(5),
                                        ),
                                        child: const Text(
                                          'MUTED',
                                          style: TextStyle(
                                            color: Colors.amber,
                                            fontSize: 9,
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  'Manage download alerts, upload & security notices',
                                  style: TextStyle(
                                    color: subtitleTextColor,
                                    fontSize: 11.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Icon(
                            LucideIcons.chevronRight,
                            color: isLight ? const Color(0xFF94A3B8) : Colors.white38,
                            size: 18,
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 16),

              // Download Alerts (Discord / Telegram)
              Container(
                padding: const EdgeInsets.all(18.0),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16.0),
                  border: Border.all(color: cardBorder),
                  boxShadow: cardShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Download Alerts (Discord / Telegram)',
                                style: TextStyle(
                                  color: titleTextColor,
                                  fontSize: 14.5,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                'Instant webhook alert when someone downloads your file',
                                style: TextStyle(color: subtitleTextColor, fontSize: 11.5),
                              ),
                            ],
                          ),
                        ),
                        Switch(
                          value: _notifyOnDownload,
                          onChanged: (v) => setState(() => _notifyOnDownload = v),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _webhookUrlController,
                      decoration: const InputDecoration(
                        labelText: 'Discord / Custom Webhook URL',
                        hintText: 'https://discord.com/api/webhooks/...',
                        isDense: true,
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _telegramTokenController,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Telegram Bot Token (Optional)',
                        isDense: true,
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _telegramChatIdController,
                      decoration: const InputDecoration(
                        labelText: 'Telegram Chat ID (Optional)',
                        isDense: true,
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton(
                        onPressed: _savingWebhook ? null : _saveWebhookSettings,
                        child: Text(_savingWebhook ? 'Saving...' : 'Save Alert Settings'),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 28),

              // Security: Logged-in Devices (Website & Android)
              Text(
                'SECURITY • LOGGED-IN DEVICES',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(18.0),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16.0),
                  border: Border.all(color: cardBorder),
                  boxShadow: cardShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Active Devices (Website & Android)',
                                style: TextStyle(color: titleTextColor, fontSize: 14.5, fontWeight: FontWeight.bold),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                'Manage sessions across your browsers and phones',
                                style: TextStyle(color: subtitleTextColor, fontSize: 11.5),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          icon: Icon(LucideIcons.refreshCw, size: 17, color: subtitleTextColor),
                          onPressed: _loadActiveDevices,
                          tooltip: 'Refresh Devices',
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    if (_loadingDevices)
                      const Center(child: Padding(padding: EdgeInsets.all(12), child: CircularProgressIndicator()))
                    else if (_activeDevices.isEmpty)
                      Text(
                        'No active device records yet (run migration 038 if missing).',
                        style: TextStyle(color: subtitleTextColor, fontSize: 12),
                      )
                    else
                      ..._activeDevices.map((device) {
                        final authService = Provider.of<AuthService>(context, listen: false);
                        final isCurrent = device['session_key'] == authService.currentSessionKey;
                        final isAndroid = device['platform'] == 'android';
                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: isLight ? const Color(0xFFF8FAFC) : Colors.white.withOpacity(0.03),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: cardBorder),
                          ),
                          child: Row(
                            children: [
                              Icon(
                                isAndroid ? LucideIcons.smartphone : LucideIcons.monitor,
                                size: 20,
                                color: isAndroid ? const Color(0xFF10B981) : const Color(0xFF6366F1),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      device['device_name']?.toString() ?? 'Unknown Device',
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(color: titleTextColor, fontSize: 13.5, fontWeight: FontWeight.w600),
                                    ),
                                    const SizedBox(height: 5),
                                    Wrap(
                                      spacing: 6,
                                      runSpacing: 4,
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: (isAndroid ? const Color(0xFF10B981) : const Color(0xFF6366F1)).withValues(alpha: 0.15),
                                            borderRadius: BorderRadius.circular(6),
                                          ),
                                          child: Text(
                                            isAndroid ? 'ANDROID' : 'WEBSITE',
                                            style: TextStyle(
                                              fontSize: 9.5,
                                              fontWeight: FontWeight.bold,
                                              color: isAndroid ? const Color(0xFF10B981) : const Color(0xFF6366F1),
                                            ),
                                          ),
                                        ),
                                        if (isCurrent)
                                          Container(
                                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                            decoration: BoxDecoration(
                                              color: const Color(0xFF4F46E5).withValues(alpha: 0.15),
                                              borderRadius: BorderRadius.circular(6),
                                            ),
                                            child: const Text(
                                              'THIS DEVICE',
                                              style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.bold, color: Color(0xFF6366F1)),
                                            ),
                                          ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 6),
                              TextButton(
                                onPressed: () => _revokeDevice(device),
                                style: TextButton.styleFrom(
                                  foregroundColor: Colors.redAccent,
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                  minimumSize: Size.zero,
                                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                ),
                                child: const Text('Log Out', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                              ),
                            ],
                          ),
                        );
                      }),
                  ],
                ),
              ),
              const SizedBox(height: 28),

              // Token / Connection section (disabled after B2 migration)
              if (false) ...[
              Text(
                'ACCOUNT & SESSION',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(18.0),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16.0),
                  border: Border.all(color: cardBorder),
                  boxShadow: cardShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(LucideIcons.key, color: sectionHeaderColor, size: 20),
                        const SizedBox(width: 12),
                        Text(
                          'Google API Permissions',
                          style: TextStyle(
                            color: titleTextColor,
                            fontSize: 14.5,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const Spacer(),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                          decoration: BoxDecoration(
                            color: (authService.profile?.googleRefreshToken != null && !authService.hasGoogleConnectionError)
                                ? Colors.green.withOpacity(0.1)
                                : Colors.red.withOpacity(0.1),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: (authService.profile?.googleRefreshToken != null && !authService.hasGoogleConnectionError)
                                  ? Colors.green.withOpacity(0.2)
                                  : Colors.red.withOpacity(0.2),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                (authService.profile?.googleRefreshToken != null && !authService.hasGoogleConnectionError)
                                    ? LucideIcons.check
                                    : LucideIcons.alertTriangle,
                                color: (authService.profile?.googleRefreshToken != null && !authService.hasGoogleConnectionError)
                                    ? Colors.green
                                    : Colors.red,
                                size: 11,
                              ),
                              const SizedBox(width: 4),
                              Text(
                                (authService.profile?.googleRefreshToken != null && !authService.hasGoogleConnectionError)
                                    ? 'Connected'
                                    : (authService.hasGoogleConnectionError ? 'Action Required' : 'Disconnected'),
                                style: TextStyle(
                                  color: (authService.profile?.googleRefreshToken != null && !authService.hasGoogleConnectionError)
                                      ? Colors.green
                                      : Colors.red,
                                  fontSize: 10,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      authService.hasGoogleConnectionError
                          ? 'A Google Drive permission or connection error was detected. You may need to re-authorize the app and ensure the target Google Drive has storage space and edit access.'
                          : 'The application requires permissions to query your Google Drive to execute proxy transfers. Link your account to start transferring files.',
                      style: TextStyle(
                        color: authService.hasGoogleConnectionError
                            ? (isLight ? Colors.red.shade800 : Colors.redAccent.shade100)
                            : subtitleTextColor,
                        fontSize: 12,
                        height: 1.5,
                      ),
                    ),
                    if (authService.profile?.googleRefreshToken == null || authService.hasGoogleConnectionError) ...[
                      const SizedBox(height: 16),
                      ElevatedButton.icon(
                        onPressed: () async {
                          try {
                            await authService.signInWithGoogle(forceConsent: true);
                          } catch (e) {
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text('Re-authorization failed: $e'),
                                  backgroundColor: Colors.redAccent,
                                ),
                              );
                            }
                          }
                        },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: authService.hasGoogleConnectionError
                              ? (isLight ? Colors.red.shade100 : Colors.red.shade900.withOpacity(0.4))
                              : (isLight ? const Color(0xFFF1F5F9) : const Color(0xFF1E293B)),
                          foregroundColor: authService.hasGoogleConnectionError
                              ? (isLight ? Colors.red.shade900 : Colors.white)
                              : (isLight ? const Color(0xFF0F172A) : Colors.white),
                          minimumSize: const Size(double.infinity, 48),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                            side: BorderSide(
                              color: authService.hasGoogleConnectionError
                                  ? Colors.redAccent.withOpacity(0.3)
                                  : (isLight ? const Color(0xFFE2E8F0) : Colors.transparent),
                            ),
                          ),
                        ),
                        icon: const Icon(LucideIcons.refreshCw, size: 14),
                        label: Text(
                          authService.hasGoogleConnectionError
                              ? 'Fix Connection / Re-authorize Google'
                              : 'Link / Re-authorize Google Drive',
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 28),
              ],

              // App Updates section
              Text(
                'APP UPDATES',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16.0),
                  border: Border.all(
                    color: updateService.hasUpdate
                        ? Colors.indigoAccent.withOpacity(0.3)
                        : cardBorder,
                  ),
                  boxShadow: cardShadow,
                ),
                child: Column(
                  children: [
                    // Navigate to Update Screen
                    InkWell(
                      borderRadius: const BorderRadius.vertical(top: Radius.circular(16)),
                      onTap: () {
                        Navigator.push(
                          context,
                          MaterialPageRoute(builder: (_) => const UpdateScreen()),
                        );
                      },
                      child: Padding(
                        padding: const EdgeInsets.all(18.0),
                        child: Row(
                          children: [
                            Stack(
                              clipBehavior: Clip.none,
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(8),
                                  decoration: BoxDecoration(
                                    color: (updateService.hasUpdate
                                            ? Colors.indigoAccent
                                            : (isLight ? const Color(0xFFF1F5F9) : Colors.white10))
                                        .withOpacity(isLight ? 0.9 : 0.15),
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Icon(
                                    LucideIcons.sparkles,
                                    color: updateService.hasUpdate
                                        ? Colors.indigoAccent
                                        : (isLight ? const Color(0xFF64748B) : Colors.white70),
                                    size: 18,
                                  ),
                                ),
                                if (updateService.hasUpdate)
                                  Positioned(
                                    top: -3,
                                    right: -3,
                                    child: Container(
                                      width: 10,
                                      height: 10,
                                      decoration: BoxDecoration(
                                        color: Colors.redAccent,
                                        shape: BoxShape.circle,
                                        border: Border.all(color: isLight ? Colors.white : const Color(0xFF0F172A), width: 1.5),
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                            const SizedBox(width: 14),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Text(
                                        'Software Update',
                                        style: TextStyle(
                                          color: titleTextColor,
                                          fontSize: 14.5,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                      if (updateService.hasUpdate) ...[
                                        const SizedBox(width: 8),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: Colors.redAccent.withOpacity(0.15),
                                            borderRadius: BorderRadius.circular(4),
                                            border: Border.all(color: Colors.redAccent.withOpacity(0.3)),
                                          ),
                                          child: const Row(
                                            mainAxisSize: MainAxisSize.min,
                                            children: [
                                              Icon(Icons.circle, color: Colors.redAccent, size: 6),
                                              SizedBox(width: 4),
                                              Text(
                                                'UPDATE AVAILABLE',
                                                style: TextStyle(
                                                  color: Colors.redAccent,
                                                  fontSize: 9.5,
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    'Installed: ${updateService.currentVersion}${updateService.hasUpdate && updateService.latestVersion != null ? " • New: ${updateService.latestVersion}" : ""}',
                                    style: TextStyle(
                                      color: updateService.hasUpdate
                                          ? (isLight ? const Color(0xFF4F46E5) : Colors.indigoAccent.shade100)
                                          : subtitleTextColor,
                                      fontSize: 12,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            Icon(LucideIcons.chevronRight, color: isLight ? const Color(0xFF94A3B8) : Colors.white38, size: 18),
                          ],
                        ),
                      ),
                    ),

                    Divider(height: 1, color: isLight ? const Color(0xFFE2E8F0) : Colors.white.withOpacity(0.06)),

                    // Auto-check on Startup Toggle
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 18.0, vertical: 12.0),
                      child: Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: isLight ? const Color(0xFFF1F5F9) : Colors.white10.withOpacity(0.08),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Icon(LucideIcons.bellRing, color: isLight ? const Color(0xFF64748B) : Colors.white70, size: 18),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Auto-check on App Open',
                                  style: TextStyle(
                                    color: titleTextColor,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  'Check for updates when app launches',
                                  style: TextStyle(color: subtitleTextColor, fontSize: 11.5),
                                ),
                              ],
                            ),
                          ),
                          Switch(
                            value: updateService.autoCheckEnabled,
                            activeColor: Colors.indigoAccent,
                            activeTrackColor: Colors.indigoAccent.withOpacity(0.4),
                            inactiveTrackColor: isLight ? const Color(0xFFE2E8F0) : Colors.white10,
                            onChanged: (value) => updateService.setAutoCheck(value),
                          ),
                        ],
                      ),
                    ),

                    if (!updateService.notificationsAllowed) ...[
                      Divider(height: 1, color: isLight ? const Color(0xFFE2E8F0) : Colors.white.withOpacity(0.06)),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 10.0),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(
                            color: Colors.amber.withOpacity(0.08),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: Colors.amber.withOpacity(0.2)),
                          ),
                          child: Row(
                            children: [
                              const Icon(LucideIcons.bellOff, color: Colors.amber, size: 16),
                              const SizedBox(width: 10),
                              const Expanded(
                                child: Text(
                                  'Notifications are off. Allow to get update alerts.',
                                  style: TextStyle(color: Colors.amber, fontSize: 11.5),
                                ),
                              ),
                              TextButton(
                                onPressed: () => updateService.requestNotificationPermission(),
                                style: TextButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                  minimumSize: Size.zero,
                                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                ),
                                child: const Text('Allow', style: TextStyle(color: Colors.amber, fontWeight: FontWeight.bold, fontSize: 12)),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],

                    Divider(height: 1, color: isLight ? const Color(0xFFE2E8F0) : Colors.white.withOpacity(0.06)),

                    // Manual Check Button
                    Padding(
                      padding: const EdgeInsets.all(16.0),
                      child: ElevatedButton.icon(
                        onPressed: updateService.isChecking
                            ? null
                            : () => updateService.checkForUpdates(context: context),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: isLight ? const Color(0xFFF1F5F9) : const Color(0xFF1E293B),
                          foregroundColor: isLight ? const Color(0xFF0F172A) : Colors.white,
                          minimumSize: const Size(double.infinity, 44),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                            side: BorderSide(color: isLight ? const Color(0xFFE2E8F0) : Colors.white.withOpacity(0.08)),
                          ),
                        ),
                        icon: updateService.isChecking
                            ? SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: isLight ? const Color(0xFF0F172A) : Colors.white,
                                ),
                              )
                            : const Icon(LucideIcons.refreshCw, size: 14),
                        label: Text(
                          updateService.isChecking ? 'Checking Updates...' : 'Check for Updates Now',
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              // About & Developer Section
              Text(
                'ABOUT & DEVELOPER',
                style: TextStyle(
                  color: sectionHeaderColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 1.0,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16.0),
                  border: Border.all(color: cardBorder),
                  boxShadow: cardShadow,
                ),
                child: InkWell(
                  borderRadius: BorderRadius.circular(16.0),
                  onTap: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => const AboutScreen()),
                    );
                  },
                  child: Padding(
                    padding: const EdgeInsets.all(18.0),
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: const Color(0xFF10B981).withOpacity(isLight ? 0.15 : 0.12),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Icon(
                            LucideIcons.info,
                            color: Color(0xFF10B981),
                            size: 18,
                          ),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'About Neo Files Transfer',
                                style: TextStyle(
                                  color: titleTextColor,
                                  fontSize: 14.5,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                'App version, website, developer info & support',
                                style: TextStyle(
                                  color: subtitleTextColor,
                                  fontSize: 11.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Icon(
                          LucideIcons.chevronRight,
                          color: isLight ? const Color(0xFF94A3B8) : Colors.white38,
                          size: 18,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 48),

              // Logout Button
              OutlinedButton.icon(
                onPressed: () => _showSignOutDialog(authService),
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.redAccent,
                  minimumSize: const Size(double.infinity, 50),
                  side: BorderSide(color: Colors.redAccent.withOpacity(isLight ? 0.4 : 0.3)),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                icon: const Icon(LucideIcons.logOut, size: 16),
                label: const Text('Logout Session', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold)),
              ),
            ],
          ),
        ),
      ),
    );
  }

}

class _ThemeOptionButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final bool isSelected;
  final bool isLightApp;
  final VoidCallback onTap;

  const _ThemeOptionButton({
    Key? key,
    required this.label,
    required this.icon,
    required this.isSelected,
    required this.isLightApp,
    required this.onTap,
  }) : super(key: key);

  @override
  Widget build(BuildContext context) {
    Color activeBg;
    Color activeText;
    Color inactiveText;

    if (isLightApp) {
      activeBg = Colors.white;
      activeText = const Color(0xFF4F46E5);
      inactiveText = Colors.grey.shade600;
    } else {
      activeBg = const Color(0xFF1E293B);
      activeText = Colors.white;
      inactiveText = Colors.grey.shade400;
    }

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(9),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        padding: const EdgeInsets.symmetric(vertical: 8),
        decoration: BoxDecoration(
          color: isSelected ? activeBg : Colors.transparent,
          borderRadius: BorderRadius.circular(9),
          boxShadow: isSelected
              ? [
                  BoxShadow(
                    color: Colors.black.withOpacity(0.08),
                    blurRadius: 4,
                    offset: const Offset(0, 1),
                  ),
                ]
              : null,
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              icon,
              size: 14,
              color: isSelected ? activeText : inactiveText,
            ),
            const SizedBox(width: 6),
            Text(
              label,
              style: TextStyle(
                fontSize: 12,
                fontWeight: isSelected ? FontWeight.bold : FontWeight.w500,
                color: isSelected ? activeText : inactiveText,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
