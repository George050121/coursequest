import { useEffect } from 'react'

/** Sets the browser tab's title to "<title> – CourseQuest" while the screen is shown. */
export function usePageTitle(title: string) {
  useEffect(() => {
    const before = document.title
    document.title = `${title} – CourseQuest`
    return () => {
      document.title = before
    }
  }, [title])
}
