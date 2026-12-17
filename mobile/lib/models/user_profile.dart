class UserProfile {
  final String id;
  final String email;
  final String name;
  final String? avatarUrl;
  final String? driveFolderId;
  final bool isFolderVerified;
  final String? googleRefreshToken;
  final bool notifyOnDownload;
  final String? downloadWebhookUrl;
  final String? telegramBotToken;
  final String? telegramChatId;
  final DateTime createdAt;
  final DateTime updatedAt;

  UserProfile({
    required this.id,
    required this.email,
    required this.name,
    this.avatarUrl,
    this.driveFolderId,
    required this.isFolderVerified,
    this.googleRefreshToken,
    this.notifyOnDownload = false,
    this.downloadWebhookUrl,
    this.telegramBotToken,
    this.telegramChatId,
    required this.createdAt,
    required this.updatedAt,
  });

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    return UserProfile(
      id: json['id'] as String,
      email: json['email'] as String,
      name: json['name'] as String? ?? '',
      avatarUrl: json['avatar_url'] as String?,
      driveFolderId: json['drive_folder_id'] as String?,
      isFolderVerified: json['is_folder_verified'] as bool? ?? false,
      googleRefreshToken: json['google_refresh_token'] as String?,
      notifyOnDownload: json['notify_on_download'] as bool? ?? false,
      downloadWebhookUrl: json['download_webhook_url'] as String?,
      telegramBotToken: json['telegram_bot_token'] as String?,
      telegramChatId: json['telegram_chat_id'] as String?,
      createdAt: DateTime.parse(json['created_at'] as String),
      updatedAt: DateTime.parse(json['updated_at'] as String),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'email': email,
      'name': name,
      'avatar_url': avatarUrl,
      'is_folder_verified': isFolderVerified,
      'created_at': createdAt.toIso8601String(),
      'updated_at': updatedAt.toIso8601String(),
    };
  }
}
