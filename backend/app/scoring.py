"""The scores the dashboard, the promotion API and the review/override code read (COU-13, COU-29).

One reviewed attempt per mission counts: the passed one with the highest review average, or the
highest-average attempt until one passes (ties go to the latest submitted). Its item scores, after
the latest instructor override per item, give the mission's best score, the skill levels and the
promotion progress. Pass or fail is re-run on those scores with `app/pass_rule.py`; the stored
`review.passed` is never read.
"""

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import missions as packages
from app.models import Attempt, AttemptStatus, Enrollment, Mission, Override, Review, Skill, SkillStatus
from app.pass_rule import mission_passed

AVERAGE_REQUIRED = 3.5
ITEM_SCORE_FLOOR = 2


def mean(values: list[int]) -> float | None:
    return sum(values) / len(values) if values else None


def rounded_mean(values: list[int]) -> int | None:
    """The nearest integer, half values up; None with no scores."""
    average = mean(values)
    return int(average + 0.5) if average is not None else None


def review_scores(review: Review, overrides: dict[tuple[int, str], int]) -> dict[str, int]:
    """The scored items of one review: the latest instructor override wins over the review."""
    scores: dict[str, int] = {}
    for key, result in review.scores.items():
        if not isinstance(result, dict):
            continue
        score = overrides.get((review.id, key), result.get("score"))
        if isinstance(score, int) and not isinstance(score, bool):
            scores[key] = score
    return scores


@dataclass(frozen=True)
class AttemptScore:
    """One reviewed attempt with the scores and average the dashboard is allowed to use."""

    attempt: Attempt
    review: Review
    scores: dict[str, int]
    average: float
    passed: bool


@dataclass(frozen=True)
class CourseScores:
    """Everything the dashboard and the promotion API show for one enrollment."""

    missions: list[Mission]
    rubric_items: dict[tuple[int, str], str | None]  # (mission id, item key) -> rubric skill
    latest_attempts: dict[int, Attempt]
    scored: list[AttemptScore]
    passed_mission_ids: set[int]
    chosen: dict[int, AttemptScore]
    promotion_scores: list[int]

    @property
    def promotion_average(self) -> float | None:
        return mean(self.promotion_scores)

    @property
    def lowest_item_score(self) -> int | None:
        return min(self.promotion_scores) if self.promotion_scores else None

    @property
    def passed_missions(self) -> int:
        return len(self.passed_mission_ids.intersection(m.id for m in self.missions))

    @property
    def eligible(self) -> bool:
        average = self.promotion_average
        lowest = self.lowest_item_score
        return (
            self.passed_missions == len(self.missions)
            and len(self.promotion_scores) == len(self.rubric_items)
            and average is not None
            and average >= AVERAGE_REQUIRED
            and lowest is not None
            and lowest >= ITEM_SCORE_FLOOR
        )

    def mission_item_scores(self, mission_id: int) -> list[int]:
        """The chosen attempt's scores for one mission's rubric items."""
        attempt = self.chosen.get(mission_id)
        if attempt is None:
            return []
        return [
            attempt.scores[item_key]
            for (row_mission_id, item_key) in self.rubric_items
            if row_mission_id == mission_id and item_key in attempt.scores
        ]

    def scores_tagged_with(self, rubric_skill: str | None) -> list[int]:
        if rubric_skill is None:
            return []
        tagged = rubric_skill.casefold()
        out: list[int] = []
        for (mission_id, item_key), tag in self.rubric_items.items():
            chosen = self.chosen.get(mission_id)
            if tag is None or chosen is None or tag.casefold() != tagged:
                continue
            if item_key in chosen.scores:
                out.append(chosen.scores[item_key])
        return out


def confirmed_skills(db: Session, course_id: int) -> list[Skill]:
    return list(
        db.scalars(
            select(Skill)
            .where(Skill.course_id == course_id, Skill.status == SkillStatus.confirmed)
            .order_by(Skill.id)
        )
    )


def collect(db: Session, enrollment: Enrollment) -> CourseScores:
    """Read the enrollment's attempts and the one reviewed attempt per mission that counts."""
    missions = list(db.scalars(select(Mission).order_by(Mission.position, Mission.id)))
    overrides: dict[tuple[int, str], int] = {}
    for override in db.scalars(
        select(Override)
        .join(Review, Override.review_id == Review.id)
        .join(Attempt, Review.attempt_id == Attempt.id)
        .where(Attempt.enrollment_id == enrollment.id)
        .order_by(Override.created_at, Override.id)
    ):
        overrides[(override.review_id, override.item)] = override.new_score

    rows = db.execute(
        select(Attempt, Review)
        .outerjoin(Review, Review.attempt_id == Attempt.id)
        .where(Attempt.enrollment_id == enrollment.id)
        .order_by(Attempt.created_at, Attempt.id, Review.created_at, Review.id)
    ).all()

    attempts: dict[int, Attempt] = {}
    latest_reviews: dict[int, Review] = {}
    for attempt, review in rows:
        attempts[attempt.id] = attempt
        if review is not None:
            latest_reviews[attempt.id] = review  # the last row per attempt is its newest review

    mission_packages = {mission.id: packages.load_mission(mission.key) for mission in missions}

    latest_attempts: dict[int, Attempt] = {}
    passed_mission_ids: set[int] = set()
    scored: list[AttemptScore] = []
    for attempt in attempts.values():
        current = latest_attempts.get(attempt.mission_id)
        if current is None or (attempt.created_at, attempt.id) > (current.created_at, current.id):
            latest_attempts[attempt.mission_id] = attempt

        review = latest_reviews.get(attempt.id)
        if review is not None:
            scores = review_scores(review, overrides)
            package = mission_packages.get(attempt.mission_id)
            passed = package is not None and mission_passed(package, scores)
            if passed:
                passed_mission_ids.add(attempt.mission_id)
            if scores:
                scored.append(
                    AttemptScore(
                        attempt=attempt,
                        review=review,
                        scores=scores,
                        average=mean(list(scores.values())) or 0.0,
                        passed=passed,
                    )
                )
        elif attempt.status == AttemptStatus.passed:
            passed_mission_ids.add(attempt.mission_id)

    rubric_items: dict[tuple[int, str], str | None] = {}
    for mission in missions:
        for item in mission.rubric:
            item_key = item.get("key")
            if isinstance(item_key, str):
                tag = item.get("skill")
                rubric_items[(mission.id, item_key)] = tag if isinstance(tag, str) else None

    chosen: dict[int, AttemptScore] = {}
    for mission in missions:
        candidates = [attempt for attempt in scored if attempt.attempt.mission_id == mission.id]
        passed_candidates = [attempt for attempt in candidates if attempt.passed]
        pool = passed_candidates or candidates
        if pool:
            chosen[mission.id] = max(
                pool,
                key=lambda attempt: (
                    attempt.average,
                    attempt.attempt.submitted_at or attempt.attempt.created_at,
                    attempt.attempt.id,
                ),
            )

    promotion_scores = [
        chosen[mission_id].scores[item_key]
        for (mission_id, item_key) in rubric_items
        if mission_id in chosen and item_key in chosen[mission_id].scores
    ]

    return CourseScores(
        missions=missions,
        rubric_items=rubric_items,
        latest_attempts=latest_attempts,
        scored=scored,
        passed_mission_ids=passed_mission_ids,
        chosen=chosen,
        promotion_scores=promotion_scores,
    )
