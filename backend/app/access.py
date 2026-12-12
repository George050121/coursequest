"""Ownership checks shared by the course routes.

Both answer 404, not 403, for a course the user may not see, so course ids cannot be probed.
"""

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Course, Enrollment, Role, User


def owned_course(db: Session, course_id: int, user: User) -> Course:
    """The course, if `user` is its instructor."""
    course = db.get(Course, course_id)
    if course is None or user.role != Role.instructor or course.instructor_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    return course


def enrollment_for(db: Session, course_id: int, user: User) -> Enrollment | None:
    if user.role != Role.student:
        return None
    return db.scalar(
        select(Enrollment).where(Enrollment.course_id == course_id, Enrollment.student_id == user.id)
    )


def readable_course(db: Session, course_id: int, user: User) -> tuple[Course, Enrollment | None]:
    """The course, if `user` teaches it or joined it, and the student's enrollment."""
    course = db.get(Course, course_id)
    enrollment = enrollment_for(db, course_id, user) if course is not None else None
    allowed = course is not None and (
        (user.role == Role.instructor and course.instructor_id == user.id) or enrollment is not None
    )
    if not allowed or course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    return course, enrollment
