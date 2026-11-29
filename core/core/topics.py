"""Interview topics per role. Each description is embedded as a search query at ingest to
find the project's code for that topic (bug fixing has no topic: it uses the bug-fix pool).
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Topic:
    id: str
    label: str
    description: str


TOPICS: dict[str, tuple[Topic, ...]] = {
    "backend": (
        Topic(
            "api_design",
            "API design",
            "How HTTP routes and endpoints are defined, validate their input and"
            " return responses and status codes.",
        ),
        Topic(
            "data_indexing",
            "Data and indexing",
            "How the code models its data, writes database queries and uses indexes"
            " or schemas to keep lookups fast.",
        ),
        Topic(
            "caching",
            "Caching",
            "Where results are cached in memory or in a store such as Redis, with"
            " expiry and invalidation of stale entries.",
        ),
        Topic(
            "concurrency_jobs",
            "Concurrency and background jobs",
            "How work runs in parallel or in the background, with queues, workers,"
            " async tasks, locks or retries.",
        ),
        Topic(
            "failure_handling",
            "Failure handling",
            "How errors and exceptions are caught, logged and turned into safe"
            " responses, with timeouts and fallbacks.",
        ),
    ),
    "frontend": (
        Topic(
            "components_state",
            "Components and state",
            "How UI components are split up and how they hold, share and update state"
            " with hooks, props or stores.",
        ),
        Topic(
            "rendering_performance",
            "Rendering performance",
            "How the UI avoids slow or repeated renders with memoization, lazy"
            " loading, keys and splitting large lists.",
        ),
        Topic(
            "data_fetching",
            "Data fetching",
            "How components load data from an API, with loading and error handling,"
            " caching and refetching.",
        ),
        Topic(
            "forms_validation",
            "Forms and validation",
            "How forms collect user input, validate fields, show validation errors"
            " and submit the data.",
        ),
        Topic(
            "ui_states",
            "Loading, empty and error states",
            "How the interface shows loading indicators, empty states, error messages"
            " and disabled buttons to the user.",
        ),
    ),
    "fullstack": (
        Topic(
            "request_flow",
            "Request flow",
            "How a user action travels from the browser through the API handler to"
            " the database and back to the screen.",
        ),
        Topic(
            "api_contract",
            "API contract",
            "How the client and the server agree on request and response shapes,"
            " types, schemas and API client code.",
        ),
        Topic(
            "auth_layers",
            "Authentication and authorization",
            "How users sign in, how tokens or sessions are checked, and how each"
            " layer limits what a user can access.",
        ),
        Topic(
            "data_consistency",
            "Data consistency",
            "How the code keeps data correct with transactions, validation and"
            " handling of concurrent or duplicate updates.",
        ),
        Topic(
            "testing_layers",
            "Testing layers",
            "How unit, integration and end-to-end tests cover the code, with"
            " fixtures, mocks and test setup.",
        ),
    ),
    "devops": (
        Topic(
            "container_images",
            "Container images",
            "How the application is packaged into a Docker image: the Dockerfile,"
            " base image, build steps and the command it runs.",
        ),
        Topic(
            "ci_cd",
            "CI/CD",
            "How the CI workflow installs, tests and builds the project on every push"
            " and how it deploys.",
        ),
        Topic(
            "config_secrets",
            "Configuration and secrets",
            "How settings and secrets are read from environment variables or config"
            " files instead of being written in the code.",
        ),
        Topic(
            "logs_metrics",
            "Logs and metrics",
            "How the application logs events and errors and exposes health checks or"
            " metrics for monitoring.",
        ),
        Topic(
            "deploy_rollback",
            "Deploy and rollback",
            "How a new version is released to servers and how a bad release would be"
            " rolled back.",
        ),
        Topic(
            "scaling_cost",
            "Scaling and cost",
            "How the services scale with load through replicas, workers, limits and"
            " resource settings, and what that costs.",
        ),
    ),
}


def all_topics() -> list[Topic]:
    """Every topic once, in role order; topic ids are unique across roles."""
    return [topic for topics in TOPICS.values() for topic in topics]
