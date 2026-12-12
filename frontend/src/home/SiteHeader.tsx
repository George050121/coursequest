import { Link } from 'react-router'
import Logo from '../components/Logo'
import { nav, signInLink } from './content'

export default function SiteHeader() {
  return (
    <header id="top" className="site-header">
      <div className="wrap site-header-inner">
        <a className="brand" href="#top">
          <Logo />
        </a>
        <nav aria-label="Main">
          <ul className="nav-links" role="list">
            {nav.map((item) => (
              <li key={item.href}>
                <a href={item.href}>{item.label}</a>
              </li>
            ))}
            <li>
              <Link to={signInLink.to}>{signInLink.label}</Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  )
}
