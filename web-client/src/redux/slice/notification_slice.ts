import {createSlice} from "@reduxjs/toolkit";
import {savedPart} from "../../lib/saved_page.ts";

interface NotificationState {
    unreadCount: number;
}

const initialState: NotificationState = {
    unreadCount: savedPart<number>("unreadCount") ?? 0
}

export const notificationSlice = createSlice({
    name: "notifications",
    initialState,
    reducers: {
        setUnreadCount: (state, action) => {
            state.unreadCount = Math.max(0, action.payload ?? 0);
        },
        clearUnreadCount: (state) => {
            state.unreadCount = 0;
        }
    }
});

export const {setUnreadCount, clearUnreadCount} = notificationSlice.actions;

export default notificationSlice.reducer;
