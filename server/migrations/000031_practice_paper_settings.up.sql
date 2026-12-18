SET NAMES utf8mb4;

ALTER TABLE `practice_paper`
    ADD COLUMN `settings` JSON NULL AFTER `time_limit_minutes`;

ALTER TABLE `practice_attempt`
    ADD COLUMN `settings` JSON NULL AFTER `time_limit_minutes`;
