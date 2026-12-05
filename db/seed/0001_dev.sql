-- Development seed: one site key, one published widget config, index pointer.
-- Idempotent: safe to run multiple times.

INSERT INTO config_versions (version, config, status, created_by, published_at)
VALUES (
  1,
  '{
    "version": 1,
    "apiVersion": "v1",
    "brand": {"primary": "#6B2C91", "logo": "https://www.au.bank.in/favicon.ico", "name": "Sahaj"},
    "placement": {"position": "bottom-right", "offset": {"x": 20, "y": 20}, "launcher": "bubble"},
    "languages": ["en", "hi", "hinglish"],
    "voice": {"input": true, "output": false},
    "suggestedQuestions": {
      "en": ["Which savings account suits me?", "Documents needed to open an account", "Latest schedule of charges", "FD rates for senior citizens"],
      "hi": ["मेरे लिए कौन सा बचत खाता सही है?", "खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?", "नवीनतम शुल्क सूची", "वरिष्ठ नागरिकों के लिए FD दरें"],
      "hinglish": ["Mere liye kaunsa savings account sahi hai?", "Account kholne ke liye kya documents chahiye?", "Latest charges kya hain?", "Senior citizen ke liye FD rate kya hai?"]
    },
    "journeys": ["find-savings-account", "compare-fd-vs-savings"],
    "disclaimers": {"general_info": "General information from the AU Bank website — not personalised financial advice."},
    "flags": {"searchOnlyFallback": true, "voiceInput": true, "journeys": true}
  }'::jsonb,
  'published',
  'seed',
  now()
)
ON CONFLICT (version) DO NOTHING;

INSERT INTO site_keys (key_hash, name, allowed_origins, config_version_id)
SELECT
  encode(digest('dev-site-key', 'sha256'), 'hex'),
  'Local demo host',
  ARRAY['http://localhost:5173', 'http://localhost:5174', 'http://localhost:3000'],
  id
FROM config_versions
WHERE version = 1
ON CONFLICT (key_hash) DO NOTHING;

INSERT INTO index_state (id, active_index_version, previous_index_version, updated_by)
VALUES (1, 1, NULL, 'seed')
ON CONFLICT (id) DO UPDATE
SET active_index_version = GREATEST(index_state.active_index_version, EXCLUDED.active_index_version),
    updated_at = now(),
    updated_by = EXCLUDED.updated_by;
