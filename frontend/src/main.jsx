import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import 'maplibre-gl/dist/maplibre-gl.css'
import './index.css'
import App from './App.jsx'
import Landing from './Landing.jsx'

document.documentElement.classList.add('js')

// #/ is the story page, #/map the live map (hash routes need no server rewrites)
function Root() {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const on = () => setHash(window.location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const isMap = hash.startsWith('#/map')
  useEffect(() => {
    document.body.dataset.page = isMap ? 'map' : 'story'
    if (!isMap && hash === '#/') window.scrollTo(0, 0)
  }, [isMap, hash])
  return isMap ? <App /> : <Landing />
}

createRoot(document.getElementById('root')).render(<Root />)
