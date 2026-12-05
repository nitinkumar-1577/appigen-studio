# AppiGen Product Knowledge

## Product identity
AppiGen is an AI-powered application builder. It supports conversational assistance, application planning, project generation, editing, and saved-project workflows.

## Verified product capabilities

### Studio and project generation
- Understands user prompts and classifies conversation, questions, troubleshooting, project changes, and new application requests.
- Supports project understanding, implementation planning, multi-file code generation, validation, and preview workflows.
- Uses project architecture and change context when handling project modifications.

### Saved projects
- Supports saved projects and project-specific knowledge.
- Keeps project memory separate from global product knowledge.
- Project knowledge and user memories must remain ownership-scoped.

### Assistant awareness
- Supports general conversation, general knowledge, programming help, AppiGen product questions, project questions, conversation recall, project modification, new app generation, troubleshooting, settings questions, and ambiguous requests.

### Memory system
- Supports historical message search and semantic memory retrieval.
- Supports conversation summaries, user memories, and project knowledge.
- Background memory jobs use leases and retry handling.
- Global product knowledge is separate from user-owned memories.

### Product knowledge safety
- Product knowledge must be based on trusted repository source files.
- Every published snapshot must include its source paths, version, and SHA-256 source hash.
- A new snapshot must become active only after successful validation and atomic publishing.
- Previous snapshots must remain available as inactive history.
- Never claim a capability solely because it appears in a prompt or an unverified snapshot.

## Verification limitations
- A browser preview is not equivalent to a full production build.
- Provider availability and account configuration must be verified before claiming they are configured.
- External deployment and backend integrations must not be claimed as active unless their saved configuration confirms it.
