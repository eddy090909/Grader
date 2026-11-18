# Classify ten numbers
for attempt in range(9):
    while True:
        text = input("Enter a number: ")
        try:
            number = float(text)
            break
        except ValueError:
            print("Invalid input")
    if number > 0:
        print("positive")
    elif number < 0:
        print("negative")
    else:
        print("zero")
