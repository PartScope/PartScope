import { createContext, useContext } from 'react'
// Keep the editor and unsaved forms mounted. Only heavyweight resources follow visibility.
export const Visibility = createContext(true)
export const useVisible = () => useContext(Visibility)
