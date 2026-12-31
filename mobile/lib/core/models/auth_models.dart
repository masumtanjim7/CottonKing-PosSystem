class BranchSummary {
  const BranchSummary({
    required this.id,
    required this.name,
    required this.code,
    required this.branchType,
  });

  final String id;
  final String name;
  final String code;
  final String branchType;

  factory BranchSummary.fromJson(Map<String, dynamic> json) {
    return BranchSummary(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      code: json['code']?.toString() ?? '',
      branchType: json['branch_type']?.toString() ?? 'WAREHOUSE',
    );
  }
}

class UserSummary {
  const UserSummary({
    required this.id,
    required this.username,
    required this.email,
    required this.firstName,
    required this.lastName,
    required this.isActive,
    required this.isSuperuser,
  });

  final int id;
  final String username;
  final String email;
  final String firstName;
  final String lastName;
  final bool isActive;
  final bool isSuperuser;

  String get displayName {
    final full = '$firstName $lastName'.trim();
    return full.isNotEmpty ? full : username;
  }

  factory UserSummary.fromJson(Map<String, dynamic> json) {
    return UserSummary(
      id: (json['id'] as num?)?.toInt() ?? 0,
      username: json['username']?.toString() ?? '',
      email: json['email']?.toString() ?? '',
      firstName: json['first_name']?.toString() ?? '',
      lastName: json['last_name']?.toString() ?? '',
      isActive: json['is_active'] as bool? ?? true,
      isSuperuser: json['is_superuser'] as bool? ?? false,
    );
  }
}

class StaffProfile {
  const StaffProfile({
    required this.id,
    required this.role,
    this.branch,
    required this.phone,
    this.employeeCode,
    required this.mustChangePassword,
    required this.hasPosPin,
    required this.isActive,
  });

  final String id;
  final String role;
  final BranchSummary? branch;
  final String phone;
  final String? employeeCode;
  final bool mustChangePassword;
  final bool hasPosPin;
  final bool isActive;

  factory StaffProfile.fromJson(Map<String, dynamic> json) {
    final branchRaw = json['branch'];
    return StaffProfile(
      id: json['id']?.toString() ?? '',
      role: json['role']?.toString() ?? 'CASHIER',
      branch: branchRaw is Map
          ? BranchSummary.fromJson(Map<String, dynamic>.from(branchRaw))
          : null,
      phone: json['phone']?.toString() ?? '',
      employeeCode: json['employee_code']?.toString(),
      mustChangePassword: json['must_change_password'] as bool? ?? false,
      hasPosPin: json['has_pos_pin'] as bool? ?? false,
      isActive: json['is_active'] as bool? ?? true,
    );
  }
}
