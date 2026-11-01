import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import { EventosProveedor } from './eventos'
import { AuthProveedor } from './auth/AuthContext'
import { DialogosProveedor } from './components/Dialogos'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProveedor>
      <EventosProveedor>
        <BrowserRouter>
          <DialogosProveedor>
            <App />
          </DialogosProveedor>
        </BrowserRouter>
      </EventosProveedor>
    </AuthProveedor>
  </StrictMode>,
)