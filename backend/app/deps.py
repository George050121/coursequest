"""Request dependencies: the signed-in user and role checks.

Every route that touches user data depends on one of these, so access control is enforced on
the server and never only in the browser.
"""

from collections.abc import Callable
from typing import Annotated

from fastapi import Cookie, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Role, User
from app.security import SESSION_COOKIE, read_session_token

DbSession = Annotated[Session, Depends(get_db)]


def current_user(
    db: DbSession,
    session: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
) -> User:
    user_id = read_session_token(session) if session else None
    user = db.get(User, user_id) if user_id is not None else None
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please sign in.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_role(role: Role) -> Callable[[User], User]:
    def check(user: CurrentUser) -> User:
        if user.role != role:
            article = "an" if role.value[0] in "aeiou" else "a"
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Only {article} {role.value} can do this.")
        return user

    return check


Student = Annotated[User, Depends(require_role(Role.student))]
Instructor = Annotated[User, Depends(require_role(Role.instructor))]
