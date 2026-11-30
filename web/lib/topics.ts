// Topic labels per id, and each role's topics, as in core/core/topics.py (a test checks
// they match). The bug-fix question uses the pseudo-topic "bugfix".
export const TOPIC_LABELS: Record<string, string> = {
  api_design: "API design",
  data_indexing: "Data and indexing",
  caching: "Caching",
  concurrency_jobs: "Concurrency and background jobs",
  failure_handling: "Failure handling",
  components_state: "Components and state",
  rendering_performance: "Rendering performance",
  data_fetching: "Data fetching",
  forms_validation: "Forms and validation",
  ui_states: "Loading, empty and error states",
  request_flow: "Request flow",
  api_contract: "API contract",
  auth_layers: "Authentication and authorization",
  data_consistency: "Data consistency",
  testing_layers: "Testing layers",
  container_images: "Container images",
  ci_cd: "CI/CD",
  config_secrets: "Configuration and secrets",
  logs_metrics: "Logs and metrics",
  deploy_rollback: "Deploy and rollback",
  scaling_cost: "Scaling and cost",
  bugfix: "Bug fixing",
};

export const ROLE_TOPICS: Record<string, string[]> = {
  backend: [
    "api_design",
    "data_indexing",
    "caching",
    "concurrency_jobs",
    "failure_handling",
  ],
  frontend: [
    "components_state",
    "rendering_performance",
    "data_fetching",
    "forms_validation",
    "ui_states",
  ],
  fullstack: [
    "request_flow",
    "api_contract",
    "auth_layers",
    "data_consistency",
    "testing_layers",
  ],
  devops: [
    "container_images",
    "ci_cd",
    "config_secrets",
    "logs_metrics",
    "deploy_rollback",
    "scaling_cost",
  ],
};

export const topicLabel = (id: string) => TOPIC_LABELS[id] ?? id;
