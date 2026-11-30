"""Every prompt text sent to the LLM. Change PROMPT_VERSION whenever a text changes."""

from collections.abc import Sequence

from core.llm.untrusted import UNTRUSTED_RULE, wrap_untrusted
from core.rag import RetrievedChunk
from core.topics import Topic

PROMPT_VERSION = "questions-2"

ROLE_LABELS = {
    "backend": "backend",
    "frontend": "frontend",
    "fullstack": "full-stack",
    "devops": "DevOps and cloud",
}

LEVEL_DEPTH = {
    "intern": "Ask what each part of the code does and why it is there.",
    "junior": "Ask how the code works, with one trade-off it makes.",
    "mid": "Ask about trade-offs and failure modes: what breaks under load.",
    "senior": (
        "Ask about system-level trade-offs, operability and cost, and what changes"
        " at 10x scale."
    ),
}

# The validator accepts only these openers (core/questions.py imports them).
OPEN_OPENERS = (
    "What",
    "How",
    "Why",
    "Walk me through",
    "Explain",
    "Describe",
    "When",
    "Where",
    "Which",
)
_OPENERS_TEXT = ", ".join(OPEN_OPENERS[:-1]) + " or " + OPEN_OPENERS[-1]

# Why the validator rejected a question; sent back to the model on the next attempt.
REJECTIONS = {
    "malformed": "the reply did not match the JSON schema.",
    "length": "it must be 20 to 250 characters.",
    "options": "it listed answer options.",
    "or_choice": 'it offered a choice joined by "or".',
    "list": "it listed approaches to choose from.",
    "hint": "it gave examples or hints.",
    "double_question": "it asked more than one thing.",
    "one_question": "it must be one sentence with one question and no line breaks.",
    "yes_no": "it was a yes/no question.",
    "not_open": f"it must start with {_OPENERS_TEXT}.",
    "unknown_chunk": "it cited a chunk id that was not given.",
    "wrong_topic": "topic_id must be the topic id you were given.",
    "no_name": "it must name a file or function from a chunk it cites.",
}


def question_system(role: str, level: str) -> str:
    return f"""You are a technical interviewer for a {ROLE_LABELS[role]} role at {level} level. You write one interview question about the candidate's own project, grounded in the code chunks you are given.

Depth for this level: {LEVEL_DEPTH[level]}

Rules for the question:
- Ask about the given code only, and name at least one file or function from a chunk you cite, exactly as it is written there.
- Cite the ids of the 1 to 3 chunks the question is about, and set topic_id to the topic id you are given.
- Start with {_OPENERS_TEXT}. Never ask a yes/no question.
- Never offer answer options, choices joined by "or", lists of approaches, examples or hints about the expected answer.
- Ask one thing only. Do not name the trade-off, technique or property you expect the candidate to bring up; let them raise it.
- One sentence, 20 to 250 characters, no line breaks.

{UNTRUSTED_RULE}"""


def _context(project_name: str, topic: Topic, chunks: Sequence[RetrievedChunk]) -> str:
    parts = [
        f"Topic id: {topic.id}",
        f"Topic: {topic.label}. {topic.description}",
        "",
        "Project name:",
        wrap_untrusted(project_name),
        "",
        "Code chunks:",
    ]
    for chunk in chunks:
        header = f"{chunk.file_path}, lines {chunk.start_line} to {chunk.end_line}, {chunk.kind}"
        if chunk.symbol:
            header += f" {chunk.symbol}"
        parts += [
            f"Chunk id {chunk.id}:",
            wrap_untrusted(f"{header}\n\n{chunk.content}"),
            "",
        ]
    return "\n".join(parts).rstrip()


def standard_user(
    project_name: str,
    topic: Topic,
    chunks: Sequence[RetrievedChunk],
    asked: Sequence[str],
) -> str:
    text = _context(project_name, topic, chunks)
    if asked:
        text += (
            "\n\nQuestions already asked in this session (ask about something else):\n"
            + wrap_untrusted("\n".join(asked))
        )
    return text + "\n\nWrite the question."


def follow_up_user(
    project_name: str,
    topic: Topic,
    chunks: Sequence[RetrievedChunk],
    previous_question: str,
    answer: str,
    weakest_dimension: str,
    weakest_reason: str,
) -> str:
    return f"""{_context(project_name, topic, chunks)}

This is a follow-up. The judge scored the candidate's last answer lowest on {weakest_dimension}. Write one new question about the same code that probes {weakest_dimension} further. Do not repeat the previous question and do not say what the answer was missing.

Previous question:
{wrap_untrusted(previous_question)}

Candidate's answer:
{wrap_untrusted(answer)}

Judge's reason:
{wrap_untrusted(weakest_reason)}

Write the follow-up question."""


def retry_note(code: str) -> str:
    return (
        f"Your previous question was rejected: {REJECTIONS[code]}"
        " Write a new question that follows every rule."
    )
