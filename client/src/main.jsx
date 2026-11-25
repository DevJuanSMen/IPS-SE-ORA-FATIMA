import React from 'react'
import ReactDOM from 'react-dom/client'
import './api/client' // configures axios (auth token + X-Org-Slug tenant header) globally
import AppRouter from './AppRouter.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <AppRouter />
    </React.StrictMode>,
)
