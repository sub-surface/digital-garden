-- Bot replies are now stored under bot:<user id> (src/worker/chat.ts botUserId),
-- so nobody can edit one as if it were their own message. Move the rows written
-- before that. Apply it after the deploy: the old Worker writes the old way.
UPDATE messages SET user_id = 'bot:' || user_id
WHERE user_id NOT LIKE 'bot:%'
  AND (username LIKE '% [Bot]'
    OR username IN ('Omnius [Witness]', 'Referee Jere', 'The Phil Chat Times', 'Sports Desk'));
