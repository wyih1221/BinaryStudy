-- Fail before dropping attachments if a long message cannot fit the old column.
ALTER TABLE assistant_message MODIFY content TEXT NOT NULL;
DROP TABLE assistant_message_attachment;
DROP TABLE assistant_attachment;
