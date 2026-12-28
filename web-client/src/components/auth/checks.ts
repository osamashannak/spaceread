import {isEmailValid, isPasswordValid, isUsernameValid} from "../../utils.ts";

const reason = (valid: true | string) => valid === true ? undefined : valid;

export const checkEmail = (email: string) => isEmailValid(email.trim()) ? undefined : "Enter an email like name@example.com.";

export const checkUsername = (username: string) => username ? reason(isUsernameValid(username)) : "Choose a username.";

export const checkPassword = (password: string) => reason(isPasswordValid(password));

export const PASSWORD_HINT = "At least 8 characters";

export const USERNAME_HINT = "3 to 20 letters, numbers, - or _";
