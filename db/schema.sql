CREATE DATABASE IF NOT EXISTS gestion_docente_dos
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE gestion_docente_dos;

CREATE TABLE IF NOT EXISTS professors (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_number VARCHAR(30) NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  email VARCHAR(180) NULL,
  department VARCHAR(160) NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  password_hash VARCHAR(255) NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 1,
  password_changed_at DATETIME NULL,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY unique_employee_number (employee_number)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS subjects (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(220) NOT NULL,
  subject_code VARCHAR(40) NULL,
  credits TINYINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY unique_subject_name (name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS teaching_assignments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  professor_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  group_code VARCHAR(40) NOT NULL,
  career VARCHAR(160) NULL,
  semester VARCHAR(80) NOT NULL,
  credits TINYINT UNSIGNED NULL,
  source_name VARCHAR(220) NULL,
  source_page SMALLINT UNSIGNED NULL,
  source_document VARCHAR(180) NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY unique_assignment (professor_id, subject_id, group_code, semester),
  CONSTRAINT fk_assignments_professor
    FOREIGN KEY (professor_id) REFERENCES professors(id)
    ON DELETE CASCADE,
  CONSTRAINT fk_assignments_subject
    FOREIGN KEY (subject_id) REFERENCES subjects(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reports (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  assignment_id INT UNSIGNED NOT NULL,
  period TINYINT UNSIGNED NOT NULL,
  enrolled_students INT UNSIGNED NOT NULL DEFAULT 0,
  approved_students INT UNSIGNED NOT NULL DEFAULT 0,
  absent_students INT UNSIGNED NOT NULL DEFAULT 0,
  approved_percentage DECIMAL(5,2) NOT NULL DEFAULT 0,
  absent_percentage DECIMAL(5,2) NOT NULL DEFAULT 0,
  reproval_percentage DECIMAL(5,2) NOT NULL DEFAULT 0,
  observations TEXT NULL,
  additional_activities TEXT NULL,
  progress_delayed TINYINT(1) NOT NULL DEFAULT 0,
  progress_notes TEXT NULL,
  status ENUM('draft', 'submitted') NOT NULL DEFAULT 'draft',
  submitted_at DATETIME NULL,
  drive_file_id VARCHAR(180) NULL,
  drive_folder_id VARCHAR(180) NULL,
  drive_web_url VARCHAR(1024) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY unique_assignment_period (assignment_id, period),
  CONSTRAINT fk_reports_assignment
    FOREIGN KEY (assignment_id) REFERENCES teaching_assignments(id)
    ON DELETE CASCADE,
  CONSTRAINT chk_report_period CHECK (period BETWEEN 1 AND 3)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS evidence_files (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id INT UNSIGNED NOT NULL,
  category VARCHAR(40) NOT NULL,
  units VARCHAR(40) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NULL,
  size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  path VARCHAR(1024) NOT NULL,
  storage_provider VARCHAR(40) NOT NULL DEFAULT 'local',
  storage_key VARCHAR(1024) NULL,
  web_url VARCHAR(1024) NULL,
  storage_folder_id VARCHAR(180) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY index_evidence_report (report_id),
  CONSTRAINT fk_evidence_report
    FOREIGN KEY (report_id) REFERENCES reports(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS academic_semesters (
  code VARCHAR(80) NOT NULL PRIMARY KEY,
  label VARCHAR(180) NOT NULL,
  period_start DATE NULL,
  period_end DATE NULL,
  period_label VARCHAR(120) NOT NULL DEFAULT '',
  is_current TINYINT(1) NOT NULL DEFAULT 0,
  drive_folder_id VARCHAR(180) NULL,
  legacy_layout TINYINT(1) NOT NULL DEFAULT 0,
  current_key TINYINT GENERATED ALWAYS AS (CASE WHEN is_current = 1 THEN 1 ELSE NULL END) STORED,
  UNIQUE KEY unique_current_semester (current_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS drive_folders (
  semester VARCHAR(80) NOT NULL,
  professor_id INT UNSIGNED NOT NULL,
  relative_path VARCHAR(512) NOT NULL,
  folder_id VARCHAR(180) NOT NULL,
  PRIMARY KEY (semester, professor_id, relative_path),
  CONSTRAINT fk_drive_folder_semester FOREIGN KEY (semester) REFERENCES academic_semesters(code),
  CONSTRAINT fk_drive_folder_professor FOREIGN KEY (professor_id) REFERENCES professors(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS department_evaluations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  professor_id INT UNSIGNED NOT NULL,
  semester VARCHAR(80) NOT NULL,
  enabled TINYINT UNSIGNED NOT NULL DEFAULT 1,
  tutoria TINYINT UNSIGNED NULL,
  investigacion TINYINT UNSIGNED NULL,
  vinculacion TINYINT UNSIGNED NULL,
  UNIQUE KEY one_department_evaluation (semester, professor_id),
  FOREIGN KEY (professor_id) REFERENCES professors(id),
  FOREIGN KEY (semester) REFERENCES academic_semesters(code),
  CHECK (tutoria IN (0, 1) AND investigacion IN (0, 1) AND vinculacion IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS department_leadership (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  professor_id INT UNSIGNED NULL,
  FOREIGN KEY (professor_id) REFERENCES professors(id),
  CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO department_leadership (id, professor_id) VALUES (1, NULL);

CREATE TABLE IF NOT EXISTS department_reviews (
  evaluation_id INT UNSIGNED NOT NULL,
  criterion TINYINT UNSIGNED NOT NULL,
  score TINYINT UNSIGNED NULL,
  note VARCHAR(1500) NOT NULL DEFAULT '',
  reviewer_id INT UNSIGNED NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (evaluation_id, criterion),
  FOREIGN KEY (evaluation_id) REFERENCES department_evaluations(id),
  FOREIGN KEY (reviewer_id) REFERENCES professors(id),
  CHECK (criterion BETWEEN 1 AND 15),
  CHECK (score BETWEEN 0 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS department_evidence (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  evaluation_id INT UNSIGNED NOT NULL,
  criterion TINYINT UNSIGNED NOT NULL,
  source ENUM('docente', 'docencia', 'tutorias', 'investigacion', 'vinculacion') NOT NULL,
  contributor_id INT UNSIGNED NOT NULL,
  upload_token CHAR(36) NOT NULL,
  title VARCHAR(180) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  path VARCHAR(1024) NOT NULL,
  storage_provider VARCHAR(40) NOT NULL,
  storage_key VARCHAR(1024) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_department_upload (evaluation_id, contributor_id, upload_token),
  KEY department_criterion (evaluation_id, criterion),
  FOREIGN KEY (evaluation_id) REFERENCES department_evaluations(id),
  FOREIGN KEY (contributor_id) REFERENCES professors(id),
  CHECK (criterion BETWEEN 1 AND 15)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
  delivery_state ENUM('prepared','submitted') NOT NULL DEFAULT 'submitted',
  prepared_revision INT UNSIGNED NULL,
  FOREIGN KEY (activity_id) REFERENCES complementary_activities(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS document_signatures (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  activity_version_id INT UNSIGNED NULL,
  grade_version_id INT UNSIGNED NULL,
  previous_signature_id INT UNSIGNED NULL,
  signer_id INT UNSIGNED NOT NULL,
  signer_name VARCHAR(220) NOT NULL,
  signer_role ENUM('professor','head') NOT NULL,
  method ENUM('draw','image','upload') NOT NULL,
  request_token CHAR(36) NOT NULL,
  source_sha256 CHAR(64) NOT NULL,
  result_sha256 CHAR(64) NOT NULL,
  placement_json TEXT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  path VARCHAR(1024) NOT NULL,
  storage_provider VARCHAR(40) NOT NULL,
  storage_key VARCHAR(1024) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_activity_signature (activity_version_id, signer_role),
  UNIQUE KEY one_grade_signature (grade_version_id, signer_role),
  UNIQUE KEY one_signature_request (signer_id, request_token),
  FOREIGN KEY (activity_version_id) REFERENCES activity_versions(id),
  FOREIGN KEY (grade_version_id) REFERENCES grade_sheet_versions(id),
  FOREIGN KEY (previous_signature_id) REFERENCES document_signatures(id),
  FOREIGN KEY (signer_id) REFERENCES professors(id),
  CHECK ((activity_version_id IS NOT NULL) <> (grade_version_id IS NOT NULL)),
  CHECK (grade_version_id IS NULL OR signer_role='professor')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
