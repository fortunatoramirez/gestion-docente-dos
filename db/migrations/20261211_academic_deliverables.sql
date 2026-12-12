CREATE TABLE IF NOT EXISTS grade_sheet_versions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  assignment_id INT UNSIGNED NOT NULL,
  upload_token CHAR(36) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  path VARCHAR(1024) NOT NULL,
  storage_provider VARCHAR(40) NOT NULL,
  storage_key VARCHAR(1024) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_grade_upload (assignment_id, upload_token),
  FOREIGN KEY (assignment_id) REFERENCES teaching_assignments(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS complementary_activities (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  professor_id INT UNSIGNED NOT NULL,
  semester VARCHAR(80) NOT NULL,
  activity_code VARCHAR(32) NOT NULL,
  activity_key VARCHAR(180) NOT NULL,
  project_name VARCHAR(220) NOT NULL,
  progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
  objective TEXT NOT NULL,
  description TEXT NOT NULL,
  goals TEXT NOT NULL,
  activities TEXT NOT NULL,
  conclusions TEXT NOT NULL,
  status ENUM('draft','submitted') NOT NULL DEFAULT 'draft',
  revision INT UNSIGNED NOT NULL DEFAULT 0,
  submitted_at TIMESTAMP NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY one_activity (professor_id, semester, activity_key),
  FOREIGN KEY (professor_id) REFERENCES professors(id),
  FOREIGN KEY (semester) REFERENCES academic_semesters(code),
  CHECK (progress BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activity_evidence (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  activity_id INT UNSIGNED NOT NULL,
  upload_token CHAR(36) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  path VARCHAR(1024) NOT NULL,
  storage_provider VARCHAR(40) NOT NULL,
  storage_key VARCHAR(1024) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_activity_upload (activity_id, upload_token),
  FOREIGN KEY (activity_id) REFERENCES complementary_activities(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activity_versions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  activity_id INT UNSIGNED NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  snapshot_json LONGTEXT NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  path VARCHAR(1024) NOT NULL,
  storage_provider VARCHAR(40) NOT NULL,
  storage_key VARCHAR(1024) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_activity_version (activity_id, version_number),
  FOREIGN KEY (activity_id) REFERENCES complementary_activities(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
