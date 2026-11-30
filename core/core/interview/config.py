"""Every weight, threshold and limit of the interview session, in one place."""

# Verdict: each role's main dimensions count double in every percentage.
MAIN_DIMENSIONS = {
    "backend": ("failure_modes", "trade_offs"),
    "frontend": ("specificity", "correctness"),
    "fullstack": ("specificity",),
    "devops": ("failure_modes",),
}
MAIN_WEIGHT = 2

# Fail below any of these (percent).
FAIL_OVERALL = 55
FAIL_TOPIC = 35
FAIL_BUGFIX = 40
# Pass needs all of these (percent); anything between is Waitlist.
PASS_OVERALL = 75
PASS_TOPIC = 55
PASS_BUGFIX = 60

# Session flow.
MAX_TOPICS = 7
MAX_QUESTIONS = 8
MAX_FOLLOW_UPS_PER_TOPIC = 2
FOLLOW_UP_AT_OR_BELOW = 1
# The dimensions a level is expected to show; only these trigger a follow-up.
FOLLOW_UP_DIMENSIONS = {
    "intern": ("correctness", "specificity"),
    "junior": ("correctness", "specificity", "trade_offs"),
    "mid": ("correctness", "specificity", "trade_offs", "failure_modes"),
    "senior": ("correctness", "specificity", "trade_offs", "failure_modes"),
}
TOPIC_CHUNKS = 5  # chunks given to the question generator per topic
RELATED_CHUNKS = 4  # extra chunks from the same files for a follow-up

# Limits.
SESSIONS_PER_DAY = 2  # per user, per Pacific day
IDLE_MINUTES = 30
MAX_ANSWER_CHARS = 4000
MAX_BUGFIX_CHARS = 20000  # the corrected function, for the bug-fix question only
