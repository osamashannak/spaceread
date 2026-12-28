import uos from "../assets/images/university/uos.png";
import uaeu from "../assets/images/university/uaeu.png";
import ku from "../assets/images/university/ku.png";
import aus from "../assets/images/university/aus.png";
import zu from "../assets/images/university/zu.png";

export const universities = [
    {
        name: "United Arab Emirates University",
        shortName: "UAEU",
        emailDomain: "uaeu.ac.ae",
        image: uaeu,
        accent: "uaeu",
    },
    {
        name: "Khalifa University",
        shortName: "KU",
        emailDomain: "ku.ac.ae",
        image: ku,
        accent: "ku",
    },
    {
        name: "University of Sharjah",
        shortName: "UOS",
        emailDomain: "sharjah.ac.ae",
        image: uos,
        accent: "uos",
    },
    {
        name: "American University of Sharjah",
        shortName: "AUS",
        emailDomain: "aus.edu",
        image: aus,
        accent: "aus",
        isNew: true,
    },
    {
        name: "Zayed University",
        shortName: "ZU",
        emailDomain: "zu.ac.ae",
        image: zu,
        accent: "zu",
        isNew: true,
    },
];

/** The university that an email address belongs to, even if the end of the address is cut off. */
export function universityOfEmail(email: string) {
    const nameOf = (domain: string | undefined) => domain?.toLowerCase().split(".")[0];
    return universities.find(({emailDomain}) => nameOf(emailDomain) === nameOf(email.split("@")[1]));
}
