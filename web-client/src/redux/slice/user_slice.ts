import {createSlice} from '@reduxjs/toolkit'
import {savedPart} from "../../lib/saved_page.ts";

interface UserState {
    id: string,
    username: string,
    email: string,
    role: string,
    status: "guest" | "authenticated" | "loading" | null
}

const initialState: UserState = {
    id: "",
    // Only so the name stays in place during a refresh. Whether they are still logged in is always asked again.
    username: savedPart<string>("username") ?? "",
    email: "",
    role: "",
    status: "loading"
}

export const userSlice = createSlice({
    name: 'user',
    initialState,
    reducers: {
        setUser: (state, action) => {
            state.id = action.payload.id ?? ""
            state.username = action.payload.username ?? ""
            state.email = action.payload.email ?? ""
            state.role = action.payload.role ?? ""
            state.status = action.payload.status ?? "guest"
        },
        clearUser: (state) => {
            state.id = ""
            state.username = ""
            state.email = ""
            state.role = ""
            state.status = "guest"
        }
    }
})

export const { setUser, clearUser } = userSlice.actions

export default userSlice.reducer
