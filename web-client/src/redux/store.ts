import { configureStore } from '@reduxjs/toolkit'
import userReducer from "./slice/user_slice.ts";
import professorReducer, {professorToSave} from "./slice/professor_slice.ts";
import notificationReducer from "./slice/notification_slice.ts";
import {savePart} from "../lib/saved_page.ts";

const store = configureStore({
    reducer: {
        user: userReducer,
        professor: professorReducer,
        notifications: notificationReducer
    },
})

savePart("professor", () => professorToSave(store.getState().professor));
savePart("username", () => store.getState().user.username);
savePart("unreadCount", () => store.getState().notifications.unreadCount);

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch

export default store;
