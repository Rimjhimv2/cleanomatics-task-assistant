# Priority Definitions & Triage Policy

Our team assigns every task one of three priority levels: `high`, `medium`, or `low`.

## High Priority
- Authentication, login, or SSO bugs blocking users from accessing the application.
- Production outages, data-loss risks, payment/checkout failures, or security vulnerabilities.
- Customer-critical blockers with a deadline within 48 hours.
- **Triage rule:** Any new bug affecting login, authentication, security, or core checkout flows defaults to `high` priority.

## Medium Priority
- Planned sprint features, capacity planning, and non-blocking UI or API improvements.
- Performance audits, monitoring tuning, and internal workflow enhancements.
- Important work targeted for completion within the current sprint (5 to 7 days) that does not currently block active users.

## Low Priority
- Documentation cleanups, minor copy adjustments, cosmetic polish, and non-urgent refactoring.
- Exploratory backlog items with flexible timelines and no immediate delivery impact.

## Difference Between Medium and High Priority
- **High priority** is reserved for urgent, user-blocking, security-critical, or revenue-impacting issues that require immediate attention (within 48 hours).
- **Medium priority** covers standard planned sprint work and important improvements that move the product forward on a normal 5 to 7 day cadence without active user impact.
