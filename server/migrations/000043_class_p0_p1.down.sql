DROP TABLE IF EXISTS study_class_comment;
DROP TABLE IF EXISTS study_class_discussion;
DROP TABLE IF EXISTS study_class_resource;
DROP TABLE IF EXISTS study_class_checkin_log;
DROP TABLE IF EXISTS study_class_checkin_task;
DROP TABLE IF EXISTS study_class_reminder;
DROP TABLE IF EXISTS study_class_announcement;

ALTER TABLE study_submission
  DROP COLUMN return_reason,
  DROP COLUMN returned_at,
  DROP COLUMN feedbacks;

ALTER TABLE study_class
  DROP INDEX uq_study_class_invite_code,
  DROP COLUMN archived_at,
  DROP COLUMN auto_approve,
  DROP COLUMN invite_code;
