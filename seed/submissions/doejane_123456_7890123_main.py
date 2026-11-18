# Positive / negative / zero
# Asks for 10 numbers and says whether each is positive, negative or zero.

count = 0
while count < 10:
    text = input("Enter a number: ")
    try:
        number = float(text)
    except ValueError:
        print("Invalid input")
        continue

    if number > 0:
        print("positive")
    elif number < 0:
        print("negative")
    else:
        print("zero")
    count += 1
