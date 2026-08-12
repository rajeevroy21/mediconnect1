import { NextResponse } from "next/server";
import {
  formatHospitalData,
  getHospitalsNearby,
  getPincodeCoordinates,
} from "@/lib/openstreetmap";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const pincode = url.searchParams.get("pincode");

    if (!pincode) {
      return NextResponse.json({ error: "Pincode is required" }, { status: 400 });
    }

    const coordinates = await getPincodeCoordinates(pincode);

    const searchRadii = [5000, 10000, 20000];
    let hospitals: Array<ReturnType<typeof formatHospitalData>> = [];

    for (const radius of searchRadii) {
      const nearbyHospitals = await getHospitalsNearby(coordinates, radius);
      const formattedHospitals = nearbyHospitals
        .filter(
          (hospital) =>
            Number.isFinite(hospital.lat) && Number.isFinite(hospital.lon)
        )
        .map((hospital) =>
          formatHospitalData(hospital, coordinates.lat, coordinates.lon)
        )
        .sort((a, b) => a.distance - b.distance);

      if (formattedHospitals.length > 0) {
        hospitals = formattedHospitals;
        break;
      }
    }

    return NextResponse.json({ hospitals });
  } catch (error) {
    console.error("Error fetching hospitals:", error);
    return NextResponse.json(
      {
        error: "Failed to fetch hospitals",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}