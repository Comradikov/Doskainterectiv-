-- Preserve active invitations redeemed by existing student accounts.
INSERT INTO access_grants (link_id,session_key,user_id,expires_at)
SELECT g.link_id,'student:' || g.user_id::text,g.user_id,max(g.expires_at)
FROM access_grants g JOIN users u ON u.id=g.user_id
WHERE u.role='student' AND g.expires_at>now()
GROUP BY g.link_id,g.user_id
ON CONFLICT (link_id,session_key) DO UPDATE
SET expires_at=greatest(access_grants.expires_at,excluded.expires_at);

ALTER TABLE materials ADD COLUMN request_id uuid;
CREATE UNIQUE INDEX material_course_requests ON materials(course_id,request_id)
WHERE course_id IS NOT NULL AND request_id IS NOT NULL;
CREATE UNIQUE INDEX material_lesson_requests ON materials(lesson_id,request_id)
WHERE lesson_id IS NOT NULL AND request_id IS NOT NULL;
