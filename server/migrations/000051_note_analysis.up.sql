CREATE TABLE assistant_analysis (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    conversation_id BIGINT NOT NULL,
    config JSON NOT NULL,
    cache_key CHAR(64) CHARACTER SET ascii NOT NULL,
    state ENUM('running','summarizing','paused','cancelled','partial','completed') NOT NULL,
    reason VARCHAR(255) NOT NULL DEFAULT '',
    input_tokens BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    reasoning_tokens BIGINT NOT NULL DEFAULT 0,
    estimated BOOLEAN NOT NULL DEFAULT FALSE,
    elapsed_ms BIGINT NOT NULL DEFAULT 0,
    calls INT NOT NULL DEFAULT 0,
    parallelism INT NOT NULL DEFAULT 3,
    next_run DATETIME(3) NOT NULL,
    KEY ix_analysis_queue (state,next_run),
    KEY ix_analysis_owner (owner_id,cache_key),
    FOREIGN KEY (conversation_id) REFERENCES assistant_conversation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Keep the original manifest even if the note is permanently deleted.
CREATE TABLE assistant_analysis_note (
    job_id BIGINT NOT NULL,
    note_id BIGINT NOT NULL,
    version CHAR(64) CHARACTER SET ascii NOT NULL,
    original_version CHAR(64) CHARACTER SET ascii NOT NULL,
    state ENUM('pending','cached','processed','failed') NOT NULL,
    failure VARCHAR(255) NOT NULL DEFAULT '',
    spans JSON NOT NULL,
    done INT NOT NULL DEFAULT 0,
    findings JSON NOT NULL,
    retries INT NOT NULL DEFAULT 0,
    ready_at DATETIME(3) NOT NULL,
    reserved_in INT NOT NULL DEFAULT 0,
    reserved_out INT NOT NULL DEFAULT 0,
    PRIMARY KEY (job_id,note_id),
    KEY ix_analysis_reuse (note_id,version,state),
    KEY ix_analysis_dispatch (job_id,state,ready_at),
    FOREIGN KEY (job_id) REFERENCES assistant_analysis(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE assistant_analysis_group (
    owner_id BIGINT NOT NULL,
    digest CHAR(64) CHARACTER SET ascii NOT NULL,
    summary TEXT NOT NULL,
    PRIMARY KEY(owner_id,digest),
    FOREIGN KEY (owner_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
