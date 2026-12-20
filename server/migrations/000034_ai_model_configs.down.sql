DROP TABLE IF EXISTS user_ai_model;

ALTER TABLE user_setting
  DROP COLUMN active_ai_model;
