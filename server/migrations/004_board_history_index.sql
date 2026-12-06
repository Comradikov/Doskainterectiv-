CREATE INDEX board_operations_object_history_idx
 ON board_operations(board_id, object_id, revision DESC);
