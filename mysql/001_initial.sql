CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) CHARACTER SET ascii NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash BINARY(32) PRIMARY KEY,
  owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at DATETIME NOT NULL,
  INDEX sessions_expiry (expires_at),
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS categories (
  owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  parent_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  parent_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (COALESCE(parent_id, '')) STORED,
  name VARCHAR(60) NOT NULL,
  PRIMARY KEY (owner_id, id),
  UNIQUE KEY categories_siblings (owner_id, parent_key, name),
  FOREIGN KEY (owner_id) REFERENCES users(id),
  FOREIGN KEY (owner_id, parent_id) REFERENCES categories(owner_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE IF NOT EXISTS questions (
  owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  source TEXT NOT NULL,
  wrong_answer TEXT NOT NULL,
  mistake_reason TEXT NOT NULL,
  answer_text TEXT NOT NULL,
  explanation_text TEXT NOT NULL,
  note TEXT NOT NULL,
  category_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  tags JSON NOT NULL,
  question_image_path VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin,
  answer_image_path VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin,
  explanation_image_path VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin,
  answer_ai BOOLEAN NOT NULL DEFAULT FALSE,
  explanation_ai BOOLEAN NOT NULL DEFAULT FALSE,
  review_due_on DATE,
  review_streak TINYINT UNSIGNED NOT NULL DEFAULT 0 CHECK (review_streak <= 4),
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (owner_id, id),
  INDEX questions_owner_recent (owner_id, created_at DESC, id DESC),
  INDEX questions_owner_due (owner_id, review_due_on),
  FOREIGN KEY (owner_id) REFERENCES users(id),
  FOREIGN KEY (owner_id, category_id) REFERENCES categories(owner_id, id),
  CHECK (CHAR_LENGTH(TRIM(body)) > 0 OR question_image_path IS NOT NULL),
  CHECK (JSON_TYPE(tags) = 'ARRAY' AND JSON_LENGTH(tags) <= 20)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE IF NOT EXISTS question_images (
  owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  question_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  path VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  bytes MEDIUMBLOB NOT NULL,
  PRIMARY KEY (owner_id, path),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions(owner_id, id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ai_providers (
  owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(80) NOT NULL,
  base_url VARCHAR(500) NOT NULL,
  protocol ENUM('chat', 'responses') NOT NULL,
  model VARCHAR(200) NOT NULL,
  vision BOOLEAN NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  default_owner CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(is_default, owner_id, NULL)) VIRTUAL UNIQUE,
  encrypted_key TEXT CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE IF NOT EXISTS ai_request_leases (
  owner_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  lease_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
